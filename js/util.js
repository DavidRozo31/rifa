// Utilidades compartidas entre la página pública y el panel.

export const pad = (n) => String(n).padStart(2, '0');

const cop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const dinero = (v) => cop.format(Number(v) || 0);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fechaLarga(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function haceCuanto(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return `hace ${Math.floor(s / 86400)} d`;
}

// Teléfono → número internacional para wa.me (Colombia por defecto).
export function telWa(tel) {
  const d = String(tel || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('3')) return '57' + d;
  return d;
}
export const linkWa = (tel, texto) => `https://wa.me/${telWa(tel)}?text=${encodeURIComponent(texto)}`;

let toastTimer;
export function toast(msg, tipo = '') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = 'toast visible ' + tipo;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 3500);
}

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const t = document.createElement('textarea');
    t.value = texto; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch { /* nada */ }
    t.remove();
  }
  toast('Copiado ✓', 'ok');
}

// Modal genérico basado en <dialog>.
export function abrirModal(html, { onOpen, ancho } = {}) {
  const d = document.createElement('dialog');
  d.className = 'modal';
  if (ancho) d.style.maxWidth = ancho;
  d.innerHTML = `<button class="modal-x" aria-label="Cerrar" data-cerrar>×</button>${html}`;
  document.body.appendChild(d);
  d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-cerrar]')) d.close();
  });
  d.addEventListener('close', () => d.remove());
  d.showModal();
  onOpen?.(d);
  return d;
}

export function confirmar(titulo, texto, { boton = 'Confirmar', peligro = false } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    const d = abrirModal(`
      <h3>${esc(titulo)}</h3>
      <p class="muted">${texto}</p>
      <div class="acciones">
        <button class="btn btn-ghost" data-cerrar>Cancelar</button>
        <button class="btn ${peligro ? 'btn-peligro' : 'btn-primario'}" data-ok>${esc(boton)}</button>
      </div>`);
    d.querySelector('[data-ok]').addEventListener('click', () => { ok = true; d.close(); });
    d.addEventListener('close', () => resolve(ok));
  });
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function bannerDemo() {
  const b = document.createElement('div');
  b.className = 'demo-banner';
  b.innerHTML = '<b>Modo demo</b> · los datos solo se guardan en este navegador. Conecta Supabase en <code>js/config.js</code> para la rifa real.';
  document.body.prepend(b);
}
