'use strict';

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vacio = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

async function api(ruta, opciones = {}) {
  const res = await fetch(ruta, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opciones,
  });
  if (res.status === 401) { location.href = '/login'; throw new Error('Sesión caducada'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

// Misma normalización que el servidor y n8n (para cruzar URLs)
function normalizarUrl(u) {
  let s = String(u || '').trim().replace(/^["'<(]+|[>"')]+$/g, '');
  if (!s || /\s/.test(s) || s.includes('@')) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (!/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return null;
    s = 'https://' + s;
  }
  try {
    const p = new URL(s);
    if (!/^https?:$/.test(p.protocol) || !p.hostname.includes('.')) return null;
    p.hash = '';
    return p.toString();
  } catch (_) { return null; }
}

// Extrae URLs de un texto libre o de un CSV (cualquier columna)
function extraerUrls(texto) {
  const celdas = String(texto || '').split(/[\r\n,;\t|]+/);
  const set = new Set();
  for (let c of celdas) {
    c = c.trim().replace(/^"+|"+$/g, '').trim();
    if (!c) continue;
    const n = normalizarUrl(c);
    if (n) set.add(n);
  }
  return [...set];
}

const hostDe = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return u; } };
const fecha = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? String(iso) : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const siNo = (v) => {
  const s = String(v ?? '').toLowerCase();
  if (['si', 'sí', 'true', 'yes'].includes(s)) return '<span class="badge b-ok">Sí</span>';
  if (['no', 'false'].includes(s)) return '<span class="badge">No</span>';
  return '<span class="muted small">—</span>';
};
const parseJSON = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return null; } };

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------
const estado = {
  filas: [],
  lotes: [],
  urlsCsv: [],
  tab: 'texto',
  orden: { col: 'fecha_analisis', dir: 'desc' },
  actual: null,
  timer: null,
};

// ---------------------------------------------------------------------------
// Entrada de URLs
// ---------------------------------------------------------------------------
function urlsEntrada() {
  return estado.tab === 'texto' ? extraerUrls($('#urls').value) : estado.urlsCsv;
}
function actualizarContador() {
  const n = urlsEntrada().length;
  $('#contador').textContent = `${n} URL${n === 1 ? '' : 's'}`;
}

$$('.tab').forEach((b) => b.addEventListener('click', () => {
  estado.tab = b.dataset.tab;
  $$('.tab').forEach((t) => t.classList.toggle('active', t === b));
  $$('.tab-body').forEach((d) => { d.hidden = d.dataset.body !== estado.tab; });
  actualizarContador();
}));
$('#urls').addEventListener('input', actualizarContador);

function leerCsv(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    estado.urlsCsv = extraerUrls(r.result);
    $('#csv-info').textContent = `${file.name}: ${estado.urlsCsv.length} URLs detectadas`;
    actualizarContador();
  };
  r.readAsText(file);
}
$('#csv').addEventListener('change', (e) => leerCsv(e.target.files[0]));
const dz = $('#dropzone');
['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
dz.addEventListener('drop', (e) => leerCsv(e.dataTransfer.files[0]));

function mensaje(el, texto, ok) {
  el.hidden = false;
  el.className = `small ${ok ? 'msg-ok' : 'msg-err'}`;
  el.textContent = texto;
}

async function enviar(urls, usarJina) {
  const r = await api('/api/escanear', { method: 'POST', body: JSON.stringify({ urls, usar_jina: usarJina }) });
  await cargarLotes();
  pintarPendientes();
  programarRefresco();
  return r;
}

$('#btn-enviar').addEventListener('click', async () => {
  const urls = urlsEntrada();
  const msg = $('#msg-envio');
  if (!urls.length) return mensaje(msg, 'Añade al menos una URL válida.', false);
  const btn = $('#btn-enviar');
  btn.disabled = true;
  try {
    const r = await enviar(urls, $('#usar-jina').checked);
    let t = `Enviadas ${r.enviadas} URLs a n8n. Irán apareciendo en la tabla.`;
    if (r.descartadas && r.descartadas.length) t += ` Descartadas: ${r.descartadas.length}.`;
    mensaje(msg, t, true);
    if (estado.tab === 'texto') $('#urls').value = '';
    actualizarContador();
  } catch (e) {
    mensaje(msg, e.message, false);
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Pendientes: URLs enviadas en las últimas 48 h que aún no tienen resultado.
// Si pasan del tiempo esperado se mueven a «sin respuesta» (error en n8n o borradas).
// ---------------------------------------------------------------------------
const clave = (u) => String(u || '').trim().toLowerCase().replace(/^https?:\/\/(www\d?\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const MIN_POR_URL = 3;     // minutos de margen por cada URL del lote
const MIN_MINIMO = 15;     // margen mínimo por lote

function pendientes() {
  const porUrl = new Map(estado.filas.map((f) => [clave(f.url), f]));
  const desc = estado.descartadas || {};
  const ahora = Date.now();
  const limite = ahora - 48 * 3600 * 1000;
  const vistos = new Set();
  const enProceso = [];
  const sinRespuesta = [];
  for (const l of estado.lotes) { // del más reciente al más antiguo
    const t = new Date(l.fecha).getTime();
    if (t < limite) continue;
    const plazo = t + Math.max(MIN_MINIMO, l.urls.length * MIN_POR_URL) * 60000;
    for (const u of l.urls) {
      const k = clave(u);
      if (vistos.has(k)) continue;
      vistos.add(k);
      if (desc[k] && new Date(desc[k]).getTime() >= t) continue;
      const f = porUrl.get(k);
      const tf = f ? new Date(f.fecha_analisis || f.updatedAt || 0).getTime() : 0;
      if (f && tf >= t - 5000) continue;
      (ahora > plazo ? sinRespuesta : enProceso).push(u);
    }
  }
  return { enProceso, sinRespuesta };
}

function pintarPendientes() {
  const { enProceso, sinRespuesta } = pendientes();
  $('#pendientes').hidden = !enProceso.length;
  $('#pend-num').textContent = enProceso.length;
  $('#pend-lista').innerHTML = enProceso.map((u) =>
    `<li>${esc(u)} <button class="link" data-quitar="${esc(u)}">quitar</button></li>`).join('');
  $('#sinresp').hidden = !sinRespuesta.length;
  $('#sinresp-num').textContent = sinRespuesta.length;
  $('#sinresp-lista').innerHTML = sinRespuesta.map((u) =>
    `<li>${esc(u)} <button class="link" data-reintentar="${esc(u)}">reintentar</button><button class="link" data-quitar="${esc(u)}">quitar</button></li>`).join('');
  estado.sinRespuesta = sinRespuesta;
  estado.enProceso = enProceso;
  return enProceso.length;
}

async function quitarPendientes(urls) {
  if (!urls.length) return;
  await api('/api/pendientes/descartar', { method: 'POST', body: JSON.stringify({ urls }) });
  await cargarLotes();
  pintarPendientes();
  programarRefresco();
}

$('#pend-toggle').addEventListener('click', () => {
  const ul = $('#pend-lista');
  ul.hidden = !ul.hidden;
  $('#pend-toggle').textContent = ul.hidden ? 'ver' : 'ocultar';
});
$('#sinresp-toggle').addEventListener('click', () => {
  const ul = $('#sinresp-lista');
  ul.hidden = !ul.hidden;
  $('#sinresp-toggle').textContent = ul.hidden ? 'ver' : 'ocultar';
});
$('#sinresp-lista').addEventListener('click', async (e) => {
  const r = e.target.dataset.reintentar;
  const q = e.target.dataset.quitar;
  try {
    if (r) { await enviar([r], $('#usar-jina').checked); mensaje($('#msg-envio'), `Reenviada ${r}.`, true); }
    if (q) await quitarPendientes([q]);
  } catch (err) { mensaje($('#msg-envio'), err.message, false); }
});
$('#pend-lista').addEventListener('click', async (e) => {
  const q = e.target.dataset.quitar;
  if (!q) return;
  try { await quitarPendientes([q]); } catch (err) { mensaje($('#msg-envio'), err.message, false); }
});
$('#pend-parar').addEventListener('click', async () => {
  const urls = estado.enProceso || [];
  if (!urls.length) return;
  try {
    await quitarPendientes(urls);
    mensaje($('#msg-envio'), `Se dejó de esperar ${urls.length} URL(s). Si n8n las termina más tarde, aparecerán igualmente en la tabla.`, true);
  } catch (err) { mensaje($('#msg-envio'), err.message, false); }
});
$('#sinresp-reintentar').addEventListener('click', async () => {
  const urls = estado.sinRespuesta || [];
  if (!urls.length) return;
  try {
    await enviar(urls, $('#usar-jina').checked);
    mensaje($('#msg-envio'), `Reenviadas ${urls.length} URLs a n8n.`, true);
  } catch (err) { mensaje($('#msg-envio'), err.message, false); }
});
$('#sinresp-quitar').addEventListener('click', async () => {
  try { await quitarPendientes(estado.sinRespuesta || []); } catch (err) { mensaje($('#msg-envio'), err.message, false); }
});

function programarRefresco() {
  clearTimeout(estado.timer);
  if (pendientes().enProceso.length) estado.timer = setTimeout(async () => { await cargarFilas(true); programarRefresco(); }, 15000);
}

// ---------------------------------------------------------------------------
// Tabla
// ---------------------------------------------------------------------------
async function cargarLotes() {
  try {
    const r = await api('/api/lotes');
    estado.lotes = r.lotes || [];
    estado.descartadas = r.descartadas || {};
  } catch (_) { /* nada */ }
}

async function cargarFilas(silencioso = false) {
  const msg = $('#msg-tabla');
  if (!silencioso) msg.textContent = 'Cargando…';
  try {
    const { filas } = await api('/api/escuelas');
    estado.filas = filas;
    msg.textContent = filas.length ? '' : 'Todavía no hay escuelas analizadas.';
  } catch (e) {
    msg.textContent = `No se pudo leer el Data Table: ${e.message}`;
  }
  pintarTabla();
  pintarPendientes();
}

function filtradas() {
  const q = $('#f-texto').value.trim().toLowerCase();
  const mod = $('#f-modalidad').value;
  const est = $('#f-estado').value;
  const cerv = $('#f-cervantes').checked;
  let rows = estado.filas.filter((f) => {
    if (mod && String(f.modalidad || '').toLowerCase() !== mod) return false;
    if (est && String(f.estado || '') !== est) return false;
    if (cerv && !['si', 'sí'].includes(String(f.acreditado_cervantes || '').toLowerCase())) return false;
    if (q) {
      const hay = Object.entries(f)
        .filter(([k]) => k !== 'datos_json')
        .map(([, v]) => String(v ?? ''))
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const { col, dir } = estado.orden;
  const val = (f) => {
    const v = col === 'nombre_empresa' ? (f.nombre_empresa || hostDe(f.url)) : f[col];
    if (col === 'precio_desde') return v === null || v === '' || v === undefined ? Infinity : Number(v);
    return String(v ?? '').toLowerCase();
  };
  rows.sort((a, b) => {
    const x = val(a); const y = val(b);
    const r = x < y ? -1 : x > y ? 1 : 0;
    return dir === 'asc' ? r : -r;
  });
  return rows;
}

function badgeModalidad(m) {
  const s = String(m || '').toLowerCase();
  if (s === 'ambas') return '<span class="badge b-acc">Presencial + online</span>';
  if (s === 'online') return '<span class="badge b-ok">Online</span>';
  if (s === 'presencial') return '<span class="badge">Presencial</span>';
  return '<span class="muted small">—</span>';
}

function celdaPrecio(f) {
  if (f.precio_desde !== null && f.precio_desde !== undefined && f.precio_desde !== '') {
    return `desde ${esc(Number(f.precio_desde).toLocaleString('es-ES'))} ${esc(f.moneda || '')}`;
  }
  return siNo(f.incluye_precios);
}

function pintarTabla() {
  const rows = filtradas();
  $('#total').textContent = estado.filas.length ? `(${rows.length} de ${estado.filas.length})` : '';
  $$('#tabla th').forEach((th) => {
    th.classList.toggle('sorted', th.dataset.sort === estado.orden.col);
    th.classList.toggle('asc', th.dataset.sort === estado.orden.col && estado.orden.dir === 'asc');
  });
  $('#tabla tbody').innerHTML = rows.map((f, i) => {
    const est = f.estado && f.estado !== 'ok'
      ? `<div><span class="badge ${f.estado === 'error' ? 'b-err' : 'b-warn'}">${esc(f.estado === 'error' ? 'Error' : 'Sin contenido')}</span></div>` : '';
    const ubic = [f.ciudad, f.pais].filter(Boolean).join(', ');
    return `<tr data-i="${i}">
      <td class="clip"><div class="nombre">${esc(f.nombre_empresa || hostDe(f.url))}</div><div class="dominio">${esc(hostDe(f.url))}</div>${est}</td>
      <td>${esc(ubic) || '<span class="muted small">—</span>'}</td>
      <td>${badgeModalidad(f.modalidad)}</td>
      <td class="clip">${esc(f.acreditaciones) || '<span class="muted small">—</span>'}</td>
      <td>${celdaPrecio(f)}</td>
      <td>${siNo(f.excursiones)}</td>
      <td>${siNo(f.alojamiento)}</td>
      <td class="small">${esc(fecha(f.fecha_analisis || f.updatedAt))}</td>
    </tr>`;
  }).join('');
  $$('#tabla tbody tr').forEach((tr) => tr.addEventListener('click', () => abrirFicha(rows[Number(tr.dataset.i)])));
}

$$('#tabla th').forEach((th) => th.addEventListener('click', () => {
  const col = th.dataset.sort;
  estado.orden = estado.orden.col === col
    ? { col, dir: estado.orden.dir === 'asc' ? 'desc' : 'asc' }
    : { col, dir: col === 'fecha_analisis' ? 'desc' : 'asc' };
  pintarTabla();
}));
['#f-texto', '#f-modalidad', '#f-estado', '#f-cervantes'].forEach((s) => $(s).addEventListener('input', pintarTabla));
$('#btn-refrescar').addEventListener('click', () => cargarFilas());

// ---------------------------------------------------------------------------
// Ficha de detalle (muestra TODOS los campos, también los que añadas al prompt)
// ---------------------------------------------------------------------------
const ETIQUETAS = {
  nombre_empresa: 'Nombre comercial', razon_social: 'Razón social', cif_nif: 'CIF / NIF / VAT',
  direccion: 'Dirección', ciudad: 'Ciudad', pais: 'País', email: 'Email', telefono: 'Teléfono',
  otras_sedes: 'Otras sedes', acreditaciones: 'Acreditaciones', acreditado_cervantes: 'Centro acreditado Cervantes',
  modalidad: 'Modalidad', tipos_cursos: 'Tipos de cursos', preparacion_dele_siele: 'Preparación DELE / SIELE',
  publico_objetivo: 'Público', incluye_precios: 'Publica precios', precios: 'Precios', matricula: 'Matrícula / inscripción',
  excursiones: 'Excursiones', excursiones_detalle: 'Detalle excursiones', actividades_culturales: 'Actividades culturales',
  alojamiento: 'Alojamiento', alojamiento_tipos: 'Tipos de alojamiento', otros_servicios: 'Otros servicios',
  idiomas_web: 'Idiomas de la web', redes_sociales: 'Redes sociales', resumen: 'Resumen', confianza: 'Confianza',
  observaciones: 'Observaciones',
};
const SECCIONES = [
  ['Empresa y datos legales', ['nombre_empresa', 'razon_social', 'cif_nif', 'direccion', 'ciudad', 'pais', 'email', 'telefono', 'otras_sedes']],
  ['Acreditaciones', ['acreditaciones', 'acreditado_cervantes']],
  ['Cursos', ['modalidad', 'tipos_cursos', 'preparacion_dele_siele', 'publico_objetivo']],
  ['Precios', ['incluye_precios', 'precios', 'matricula']],
  ['Actividades y servicios', ['excursiones', 'excursiones_detalle', 'actividades_culturales', 'alojamiento', 'alojamiento_tipos', 'otros_servicios']],
  ['Otros', ['idiomas_web', 'redes_sociales', 'resumen', 'confianza', 'observaciones']],
];
const etiqueta = (k) => ETIQUETAS[k] || k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function valorHtml(k, v) {
  if (k === 'precios' && Array.isArray(v)) {
    if (!v.length) return '<span class="muted">—</span>';
    return `<table class="precios"><thead><tr><th>Concepto</th><th>Importe</th><th>Unidad</th><th>Notas</th></tr></thead><tbody>${
      v.map((p) => `<tr><td>${esc(p.concepto)}</td><td>${esc(p.importe ?? '')} ${esc(p.moneda || '')}</td><td>${esc(p.unidad || '')}</td><td>${esc(p.notas || '')}</td></tr>`).join('')
    }</tbody></table>`;
  }
  if (Array.isArray(v)) {
    return v.map((x) => (typeof x === 'object' ? esc(JSON.stringify(x)) : esc(x))).join(' | ');
  }
  if (v && typeof v === 'object') return esc(JSON.stringify(v, null, 2));
  if (typeof v === 'string' && /^https?:\/\//.test(v)) return `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>`;
  return esc(v);
}

function campo(k, v) {
  if (vacio(v)) return '';
  return `<div class="campo"><div class="k">${esc(etiqueta(k))}</div><div class="v">${valorHtml(k, v)}</div></div>`;
}

function abrirFicha(f) {
  estado.actual = f;
  $('#ficha-titulo').textContent = f.nombre_empresa || hostDe(f.url);
  $('#ficha-url').textContent = f.url;
  $('#ficha-url').href = f.url;
  const datos = parseJSON(f.datos_json) || {};
  let html = '';
  if (f.estado && f.estado !== 'ok') {
    html += `<div class="campo"><div class="k">Estado</div><div class="v"><span class="badge b-err">${esc(f.estado)}</span> ${esc(f.error || '')}</div></div>`;
  }
  const usados = new Set();
  for (const [titulo, claves] of SECCIONES) {
    const bloque = claves.map((k) => { usados.add(k); return campo(k, datos[k] !== undefined ? datos[k] : f[k]); }).join('');
    if (bloque) html += `<div class="sec">${esc(titulo)}</div>${bloque}`;
  }
  // Campos nuevos que hayas añadido al prompt de n8n
  const extra = Object.keys(datos).filter((k) => !usados.has(k)).map((k) => campo(k, datos[k])).join('');
  if (extra) html += `<div class="sec">Campos adicionales</div>${extra}`;
  html += `<div class="sec">Análisis</div>${campo('paginas_analizadas', f.paginas_analizadas)}${campo('fecha_analisis', fecha(f.fecha_analisis || f.updatedAt))}${campo('lote', f.lote)}`;
  $('#ficha-cuerpo').innerHTML = html || '<p class="muted">Sin datos.</p>';
  $('#ficha').hidden = false;
  $('#overlay').hidden = false;
}
function cerrarFicha() { $('#ficha').hidden = true; $('#overlay').hidden = true; estado.actual = null; }
$('#ficha-cerrar').addEventListener('click', cerrarFicha);
$('#overlay').addEventListener('click', cerrarFicha);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarFicha(); });

$('#ficha-reanalizar').addEventListener('click', async () => {
  const f = estado.actual;
  if (!f) return;
  try {
    await enviar([f.url], $('#usar-jina').checked);
    mensaje($('#msg-envio'), `Reenviada ${f.url} a n8n.`, true);
    cerrarFicha();
  } catch (e) { alert(e.message); }
});
$('#ficha-borrar').addEventListener('click', async () => {
  const f = estado.actual;
  if (!f || !confirm(`¿Borrar ${f.url} del Data Table?`)) return;
  try {
    await api('/api/borrar', { method: 'POST', body: JSON.stringify({ url: f.url }) });
    cerrarFicha();
    await cargarFilas();
  } catch (e) { alert(e.message); }
});

// ---------------------------------------------------------------------------
// Exportar CSV (filas filtradas, todas las columnas; separador ; para Excel)
// ---------------------------------------------------------------------------
$('#btn-exportar').addEventListener('click', () => {
  const rows = filtradas();
  if (!rows.length) return;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => !['id', 'createdAt'].includes(c));
  const celda = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(';'), ...rows.map((r) => cols.map((c) => celda(r[c])).join(';'))].join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `escuelas-ele-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

// ---------------------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------------------
(async function init() {
  try {
    const st = await api('/api/estado');
    $('#aviso-n8n').hidden = st.n8n;
  } catch (_) { /* nada */ }
  await cargarLotes();
  await cargarFilas();
  programarRefresco();
})();
