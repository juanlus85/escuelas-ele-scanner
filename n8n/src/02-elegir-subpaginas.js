// Elige las subpáginas más útiles de la web (precios, cursos, aviso legal, alojamiento…)
// Puedes añadir palabras clave o cambiar los pesos en REGLAS.

const REGLAS = [
  [/(precio|tarifa|price|pricing|fee|rates|cost|preis|prix|tarif|prezz|preco|preço)/i, 10],
  [/(aviso[-_ ]?legal|legal|impressum|mentions|condiciones|terms|terminos|términos|privacidad|privacy)/i, 9],
  [/(acredita|accredit|cervantes|calidad|quality|eaquals|fedele|ialc|dele|siele|examen|exam)/i, 9],
  [/(curso|course|kurs|cours|corsi|clases|classes|lessons|programa|program|spanish|espanol|español|intensiv)/i, 8],
  [/(online|virtual|zoom|distancia|remote)/i, 6],
  [/(alojamiento|accommodation|housing|unterkunft|logement|alloggio|familia|homestay|residencia|residence)/i, 6],
  [/(excursion|excursiones|trips|activit|actividad|ocio|leisure|cultural|tours|visitas)/i, 6],
  [/(quienes|nosotros|about|sobre|escuela|school|uber-uns|qui-sommes|chi-siamo)/i, 5],
  [/(contact|kontakt|contatt)/i, 4],
  [/(faq|preguntas)/i, 3],
];
const EXCLUIR = /\.(jpe?g|png|gif|svg|webp|ico|pdf|zip|rar|docx?|xlsx?|pptx?|mp4|mp3|avi|css|js|xml|json)(\?|$)|\/(wp-content|wp-json|wp-admin|feed|tag|author|category|cart|carrito|checkout|login|my-account|mi-cuenta|cdn-cgi)(\/|$)|\/(19|20)\d\d\/\d\d\/|[?&](replytocom|share|add-to-cart)=/i;

const escuela = $('Bucle escuelas').first().json;
const resp = $input.first().json;
const html = typeof resp.data === 'string' ? resp.data : '';
const max = Math.max(1, Number(escuela.max_paginas) || 8) - 1;

let base;
try { base = new URL(escuela.url); } catch (e) { base = null; }
const host = base ? base.hostname.replace(/^www\./, '') : '';
const segInicial = base ? (base.pathname.split('/')[1] || '').toLowerCase() : '';

const enlaces = new Map();
function add(href, texto) {
  if (!base || !href) return;
  try {
    const u = new URL(String(href).replace(/&amp;/g, '&').trim(), base);
    if (!/^https?:$/.test(u.protocol)) return;
    if (u.hostname.replace(/^www\./, '') !== host) return;
    u.hash = '';
    const s = u.toString();
    if (s === base.toString() || EXCLUIR.test(s)) return;
    enlaces.set(s, (enlaces.get(s) || '') + ' ' + String(texto || '').replace(/<[^>]+>/g, ' '));
  } catch (e) { /* enlace no válido */ }
}

// HTML normal
for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) add(m[1], m[2]);
// Markdown (modo Jina)
for (const m of html.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)) add(m[2], m[1]);

const puntuadas = [];
for (const [url, texto] of enlaces) {
  let ruta = url;
  try { ruta = decodeURIComponent(new URL(url).pathname + ' ' + new URL(url).search); } catch (e) { /* nada */ }
  const ref = (ruta + ' ' + texto).toLowerCase();
  let p = 0;
  for (const [re, peso] of REGLAS) if (re.test(ref)) p += peso;
  if (p <= 0) continue;
  const segs = new URL(url).pathname.split('/').filter(Boolean);
  // Penaliza versiones de la web en otros idiomas (/de/, /fr/, /it/…)
  const s0 = (segs[0] || '').toLowerCase();
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(s0) && s0 !== segInicial && !['es', 'en'].includes(s0)) p -= 8;
  if (segs.length > 3) p -= 3;
  puntuadas.push({ url, p });
}
puntuadas.sort((a, b) => b.p - a.p || a.url.length - b.url.length);

const elegidas = puntuadas.filter((x) => x.p > 0).slice(0, max);
if (!elegidas.length) {
  // Sin subpáginas: devolvemos la portada marcada como duplicada para que el flujo continúe
  return [{ json: { url: escuela.url, fetch_url: escuela.fetch_url, duplicado: true } }];
}
return elegidas.map((x) => ({
  json: { url: x.url, fetch_url: escuela.usar_jina ? 'https://r.jina.ai/' + x.url : x.url, duplicado: false },
}));
