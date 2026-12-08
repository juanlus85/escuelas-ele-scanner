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
const resp = $input.first().json; // viene de "Portada final"
const html = typeof resp.data === 'string' ? resp.data : '';
const usarJina = resp.via === 'jina';
const max = Math.max(1, Number(escuela.max_paginas) || 8) - 1;

const base = parseUrl(escuela.url);
const baseStr = base ? urlStr(base) : '';
const host = base ? base.host.replace(/^www\./, '') : '';
const segInicial = base ? (base.path.split('/')[1] || '').toLowerCase() : '';

const enlaces = new Map();
function add(href, texto) {
  if (!base || !href) return;
  const u = resolveUrl(href, base);
  if (!u) return;
  if (u.host.replace(/^www\./, '') !== host) return;
  const s = urlStr(u);
  if (s === baseStr || EXCLUIR.test(s)) return;
  enlaces.set(s, (enlaces.get(s) || '') + ' ' + String(texto || '').replace(/<[^>]+>/g, ' '));
}

// HTML normal
for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) add(m[1], m[2]);
// Markdown (modo Jina)
for (const m of html.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)) add(m[2], m[1]);

const puntuadas = [];
for (const [url, texto] of enlaces) {
  const pu = parseUrl(url);
  let ruta = pu.path + ' ' + pu.search;
  try { ruta = decodeURIComponent(ruta); } catch (e) { /* nada */ }
  const ref = (ruta + ' ' + texto).toLowerCase();
  let p = 0;
  for (const [re, peso] of REGLAS) if (re.test(ref)) p += peso;
  if (p <= 0) continue;
  const segs = pu.path.split('/').filter(Boolean);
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
  return [{ json: { url: escuela.url, fetch_url: escuela.url, duplicado: true } }];
}
return elegidas.map((x) => ({
  json: { url: x.url, fetch_url: usarJina ? 'https://r.jina.ai/' + x.url : x.url, duplicado: false },
}));
