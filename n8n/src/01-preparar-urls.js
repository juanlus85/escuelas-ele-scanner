// ===================== CONFIGURACIÓN =====================
const MAX_PAGINAS = 8;          // portada + subpáginas que se leen por escuela
// =========================================================

const body = $input.first().json.body || {};
const lista = Array.isArray(body.urls) ? body.urls : String(body.urls || '').split(/[\s,;]+/);
const usarJina = body.usar_jina === true || body.usar_jina === 'true';
const lote = String(body.lote || new Date().toISOString());

const vistos = new Set();
const salida = [];
for (let u of lista) {
  u = String(u || '').trim();
  if (!u) continue;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  let p;
  try { p = new URL(u); } catch (e) { continue; }
  p.hash = '';
  const url = p.toString();
  if (vistos.has(url)) continue;
  vistos.add(url);
  salida.push({
    json: {
      url,
      dominio: p.hostname.replace(/^www\./, ''),
      lote,
      usar_jina: usarJina,
      max_paginas: MAX_PAGINAS,
      fetch_url: usarJina ? 'https://r.jina.ai/' + url : url,
    },
  });
}
return salida;
