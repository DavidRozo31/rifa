import api, { DEMO } from './api.js';
import { $, pad, dinero, esc, fechaLarga, linkWa, toast, copiar, abrirModal, debounce, bannerDemo } from './util.js';

const LS_COMPRAS = 'rifa-mis-compras';
const LS_DATOS = 'rifa-mis-datos';

let settings = null;
let tickets = [];
const seleccion = new Set();

const leerLS = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const escribirLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };

if (DEMO) bannerDemo();

// ------------------------------------------------------------ Carga
async function cargar() {
  try {
    [settings, tickets] = await Promise.all([api.getSettings(), api.getTickets()]);
    // Si alguien tomó un número que yo tenía seleccionado, lo quito.
    const perdidos = [...seleccion].filter((n) => tickets[n]?.estado !== 'libre');
    perdidos.forEach((n) => seleccion.delete(n));
    if (perdidos.length) toast(`Alguien acaba de apartar: ${perdidos.map(pad).join(', ')}`, 'error');
    render();
  } catch (e) {
    $('#grilla').innerHTML = `<div class="cargando" style="grid-column:1/-1">No se pudo cargar la rifa. ${esc(e.message)}</div>`;
  }
}

// ------------------------------------------------------------ Render
function render() {
  const s = settings;
  document.title = `${s.titulo} · Elige tu número`;
  $('#titulo').textContent = s.titulo;
  $('#descripcion').textContent = s.descripcion || '';
  $('#premio').innerHTML = s.premio ? `Premio: <b>${esc(s.premio)}</b>` : '';
  $('#premio-card-nombre').textContent = s.premio || 'Figura de la Sagrada Familia';
  $('#precio').textContent = dinero(s.precio_numero);
  $('#fecha').textContent = s.fecha_sorteo
    ? new Date(s.fecha_sorteo + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })
    : 'Por definir';
  $('#fecha').title = fechaLarga(s.fecha_sorteo);

  const vendidos = tickets.filter((t) => t.estado === 'vendido').length;
  const libres = tickets.filter((t) => t.estado === 'libre').length;
  $('#disponibles').textContent = `${libres} / 100`;
  $('#barra').style.width = `${vendidos}%`;
  $('#txt-vendidos').textContent = `${vendidos} vendidos`;
  $('#txt-loteria').textContent = s.loteria ? `Juega con ${s.loteria}` : '';
  $('#footer-reserva').textContent = s.horas_reserva
    ? `Si no se confirma el pago en ${s.horas_reserva} horas, el número vuelve a quedar disponible.` : '';

  // Ganador / estado
  const g = $('#ganador');
  if (s.estado === 'sorteada' && s.numero_ganador != null) {
    g.classList.remove('oculto');
    g.innerHTML = `<div>🎉 Número ganador 🎉</div><div class="gnum">${pad(s.numero_ganador)}</div>
      <div>${s.ganador_nombre ? `¡Felicitaciones, <b>${esc(s.ganador_nombre)}</b>!` : 'Este número no fue vendido.'}</div>`;
  } else g.classList.add('oculto');

  const av = $('#aviso-cerrada');
  if (s.estado === 'cerrada') {
    av.classList.remove('oculto');
    av.textContent = '⏸️ La venta de números está cerrada por ahora.';
  } else av.classList.add('oculto');

  renderGrilla();
  renderBarra();
  renderMisCompras();
}

function renderGrilla() {
  const misIds = new Set(leerLS(LS_COMPRAS, []).map((c) => c.id));
  const frag = document.createDocumentFragment();
  for (const t of tickets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.n = t.numero;
    b.textContent = pad(t.numero);
    let cls = 'num';
    let estado = 'disponible';
    if (settings.numero_ganador === t.numero && settings.estado === 'sorteada') cls += ' ganador-num';
    if (t.estado === 'vendido') { cls += ' vendido'; estado = 'vendido'; }
    else if (t.estado === 'reservado') { cls += ' reservado'; estado = 'apartado'; }
    else if (seleccion.has(t.numero)) { cls += ' sel'; estado = 'seleccionado'; }
    if (t.solicitud_id && misIds.has(t.solicitud_id)) cls += ' mio';
    b.className = cls;
    b.setAttribute('aria-label', `Número ${pad(t.numero)}, ${estado}`);
    b.setAttribute('aria-pressed', seleccion.has(t.numero));
    frag.appendChild(b);
  }
  $('#grilla').replaceChildren(frag);
}

function renderBarra() {
  const n = seleccion.size;
  $('#barra-compra').classList.toggle('visible', n > 0);
  if (!n) return;
  $('#sel-cant').textContent = `${n} número${n > 1 ? 's' : ''}: ${[...seleccion].sort((a, b) => a - b).map(pad).join(', ')}`;
  $('#sel-total').textContent = dinero(n * settings.precio_numero);
}

function estadoCompra(c) {
  const mios = tickets.filter((t) => t.solicitud_id === c.id);
  if (!mios.length) return { clase: 'rechazada', txt: 'No confirmada' };
  if (mios.every((t) => t.estado === 'vendido')) return { clase: 'aprobada', txt: '✓ Confirmada' };
  return { clase: 'pendiente', txt: 'Pendiente de pago' };
}

function renderMisCompras() {
  const compras = leerLS(LS_COMPRAS, []);
  $('#mis-numeros').classList.toggle('oculto', !compras.length);
  $('#mis-lista').innerHTML = compras.map((c) => {
    const e = estadoCompra(c);
    return `<li>
      <div>
        <div class="chips">${c.numeros.map((n) => `<span class="chip">${pad(n)}</span>`).join('')}</div>
        <small class="muted">${dinero(c.total)}</small>
      </div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
        <span class="estado ${e.clase}">${e.txt}</span>
        ${e.clase === 'pendiente' ? `<button class="btn btn-sm btn-ghost" data-pagar="${c.id}">Cómo pagar</button>` : ''}
        ${e.clase === 'rechazada' ? `<button class="btn btn-sm btn-ghost" data-quitar="${c.id}" aria-label="Quitar">✕</button>` : ''}
      </div>
    </li>`;
  }).join('');
}

// ------------------------------------------------------------ Interacción
$('#grilla').addEventListener('click', (e) => {
  const b = e.target.closest('.num');
  if (!b || !settings) return;
  const n = Number(b.dataset.n);
  const t = tickets[n];
  if (t.estado === 'vendido') return toast(`El ${pad(n)} ya fue vendido.`);
  if (t.estado === 'reservado') return toast(`El ${pad(n)} está apartado, esperando pago.`);
  if (settings.estado !== 'abierta') return toast('La venta está cerrada.');
  if (seleccion.has(n)) seleccion.delete(n);
  else {
    if (seleccion.size >= settings.max_por_compra) return toast(`Máximo ${settings.max_por_compra} números por compra.`);
    seleccion.add(n);
  }
  renderGrilla();
  renderBarra();
});

$('#premio-foto').addEventListener('click', () => {
  const img = $('#premio-foto img');
  abrirModal(`<img src="${img.src}" alt="${esc(img.alt)}">`).classList.add('foto');
});

$('#btn-limpiar').addEventListener('click', () => { seleccion.clear(); renderGrilla(); renderBarra(); });
$('#btn-comprar').addEventListener('click', abrirFormulario);

$('#mis-lista').addEventListener('click', (e) => {
  const pagar = e.target.closest('[data-pagar]');
  const quitar = e.target.closest('[data-quitar]');
  if (pagar) {
    const c = leerLS(LS_COMPRAS, []).find((x) => x.id === pagar.dataset.pagar);
    if (c) mostrarPago(c);
  }
  if (quitar) {
    escribirLS(LS_COMPRAS, leerLS(LS_COMPRAS, []).filter((x) => x.id !== quitar.dataset.quitar));
    renderMisCompras();
  }
});

function abrirFormulario() {
  const nums = [...seleccion].sort((a, b) => a - b);
  const datos = leerLS(LS_DATOS, {});
  const d = abrirModal(`
    <h3>Apartar ${nums.length > 1 ? 'tus números' : 'tu número'}</h3>
    <div class="chips" style="margin:10px 0">${nums.map((n) => `<span class="chip p">${pad(n)}</span>`).join('')}</div>
    <div class="total-linea"><span>Total a pagar</span><b>${dinero(nums.length * settings.precio_numero)}</b></div>
    <form id="form-compra" novalidate>
      <div class="campo">
        <label for="f-nombre">Nombre completo</label>
        <input id="f-nombre" type="text" autocomplete="name" required minlength="3" maxlength="80" value="${esc(datos.nombre || '')}" placeholder="Ej: Ana María Pérez">
      </div>
      <div class="campo">
        <label for="f-tel">Celular (WhatsApp)</label>
        <input id="f-tel" type="tel" inputmode="tel" autocomplete="tel" required value="${esc(datos.telefono || '')}" placeholder="Ej: 300 123 4567">
        <small>Lo usamos solo para confirmarte la compra.</small>
      </div>
      <button class="btn btn-primario btn-bloque" type="submit">Apartar y ver cómo pagar</button>
    </form>`, {
    onOpen: (dlg) => setTimeout(() => dlg.querySelector(datos.nombre ? '#f-tel' : '#f-nombre').focus(), 50),
  });

  d.querySelector('#form-compra').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nombre = d.querySelector('#f-nombre').value.trim();
    const telefono = d.querySelector('#f-tel').value.trim();
    if (nombre.length < 3) return toast('Escribe tu nombre completo.', 'error');
    if (telefono.replace(/\D/g, '').length < 7) return toast('Escribe un celular válido.', 'error');
    const btn = ev.submitter || d.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Apartando…';
    try {
      const r = await api.reservar(nombre, telefono, nums);
      escribirLS(LS_DATOS, { nombre, telefono });
      const compra = { id: r.id, numeros: r.numeros, total: r.total, nombre, fecha: new Date().toISOString() };
      escribirLS(LS_COMPRAS, [compra, ...leerLS(LS_COMPRAS, [])].slice(0, 20));
      seleccion.clear();
      d.close();
      await cargar();
      mostrarPago(compra, true);
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false; btn.textContent = 'Apartar y ver cómo pagar';
      cargar();
    }
  });
}

function mostrarPago(c, recien = false) {
  const s = settings;
  const nums = c.numeros.map(pad).join(', ');
  const msg = `Hola 👋, soy ${c.nombre || ''}. Aparté ${c.numeros.length > 1 ? 'los números' : 'el número'} ${nums} de la rifa "${s.titulo}" por ${dinero(c.total)}. Te envío el comprobante de pago:`;
  const datosPago = [
    s.nequi_numero && { k: 'Nequi', v: s.nequi_numero },
    s.llave && { k: 'Llave (Bre-B)', v: s.llave },
  ].filter(Boolean);

  abrirModal(`
    ${recien ? '<div class="exito-icono">✓</div><h3 style="text-align:center">¡Listo! Ya vas a pagar</h3>' : '<h3>Cómo pagar</h3>'}
    <p class="muted" style="text-align:${recien ? 'center' : 'left'};margin-top:0">
      ${c.numeros.length > 1 ? 'Tus números' : 'Tu número'} <b>${nums}</b> ${c.numeros.length > 1 ? 'quedaron apartados' : 'quedó apartado'}.
    </p>
    <ol class="pasos">
      <li><div>
        Envía <b>${dinero(c.total)}</b> a:
        ${datosPago.length ? datosPago.map((d) => `
          <div class="dato-pago"><div><span>${d.k}</span><b>${esc(d.v)}</b></div>
          <button class="btn btn-sm btn-ghost" data-copiar="${esc(d.v)}">Copiar</button></div>`).join('')
          : '<div class="dato-pago"><div><b>El organizador te enviará los datos de pago.</b></div></div>'}
        ${s.titular ? `<small class="muted">A nombre de ${esc(s.titular)}</small>` : ''}
      </div></li>
      <li><div>Toma <b>captura de pantalla</b> del comprobante y envíala por WhatsApp${s.whatsapp_admin ? ` al <b>${esc(s.whatsapp_admin)}</b>` : ''}.</div></li>
      <li><div>Te confirmaremos la compra pronto y tu número aparecerá como <b>vendido</b> para todos.</div></li>
    </ol>
    ${s.whatsapp_admin ? `<a class="btn btn-wa btn-bloque" target="_blank" rel="noopener" href="${linkWa(s.whatsapp_admin, msg)}">Enviar comprobante por WhatsApp</a>` : ''}
    ${s.horas_reserva ? `<p class="muted" style="font-size:.85rem;text-align:center;margin:12px 0 0">Tienes ${s.horas_reserva} horas para pagar; si no, el número se libera.</p>` : ''}
  `, {
    onOpen: (dlg) => dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-copiar]');
      if (b) copiar(b.dataset.copiar);
    }),
  });
}

// ------------------------------------------------------------ Arranque
api.liberarVencidas().catch(() => {}).finally(cargar);
api.subscribe(['tickets', 'settings'], debounce(cargar, 250));
setInterval(cargar, 45000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
