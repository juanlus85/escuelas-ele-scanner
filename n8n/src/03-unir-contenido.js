// Limpia el HTML de cada página y lo une en un solo texto para la IA
const MAX_POR_PAGINA = 12000;  // caracteres por página
const MAX_TOTAL = 60000;       // caracteres en total (≈ 15-20k tokens)

const escuela = $('Bucle escuelas').first().json;
const portada = $('Portada final').first().json;
const pedidas = $('Elegir subpáginas').all().map((i) => i.json);
const respuestas = $input.all().map((i) => i.json);

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', pound: '£', copy: '©', reg: '®', ordm: 'º', ordf: 'ª', iexcl: '¡', iquest: '¿', ntilde: 'ñ', Ntilde: 'Ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', uuml: 'ü', ccedil: 'ç', middot: '·', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
function decodificar(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENT[n] !== undefined ? ENT[n] : m));
}

function limpiar(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  // Jina añade al final una lista de todos los enlaces: no aporta a la IA
  let s = raw.split(/\n\s*Links\/Buttons:\s*\n/)[0];
  const esHtml = /<(html|body|div|p|a)\b/i.test(s);
  if (esHtml) {
    const titulo = (s.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const desc = (s.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || [])[1] || '';
    s = s
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|iframe|template|head)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|hr)\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|ul|ol|table|address|dd|dt)>/gi, '\n')
      .replace(/<\/t[dh]>/gi, ' | ')
      .replace(/<li\b[^>]*>/gi, '- ')
      .replace(/<[^>]+>/g, ' ');
    s = (titulo ? `TÍTULO: ${titulo}\n` : '') + (desc ? `DESCRIPCIÓN: ${desc}\n` : '') + s;
  }
  s = decodificar(s)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')       // imágenes markdown
    .replace(/\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '$1') // enlaces markdown -> solo texto
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n');
  return s.trim();
}

// Quita las líneas repetidas entre páginas (menús, pies…) para ahorrar tokens
const vistas = new Set();
function sinRepetidas(texto) {
  return texto.split('\n').filter((l) => {
    const k = l.trim().toLowerCase();
    if (k.length < 3) return false;
    if (k.length < 200 && vistas.has(k)) return false;
    vistas.add(k);
    return true;
  }).join('\n');
}

const paginas = [];
let errorDescarga = '';
const txtPortada = limpiar(portada.data);
if (!txtPortada && portada.error) errorDescarga = portada.error;
paginas.push({ url: escuela.url, texto: txtPortada });

respuestas.forEach((r, i) => {
  const p = pedidas[i] || {};
  if (p.duplicado) return;
  paginas.push({ url: p.url, texto: limpiar(r.data) });
});

let total = 0;
const partes = [];
const usadas = [];
for (const p of paginas) {
  if (!p.texto) continue;
  let t = sinRepetidas(p.texto).slice(0, MAX_POR_PAGINA);
  if (!t) continue;
  if (total + t.length > MAX_TOTAL) t = t.slice(0, Math.max(0, MAX_TOTAL - total));
  if (!t) break;
  partes.push(`\n### PÁGINA: ${p.url}\n${t}`);
  usadas.push(p.url);
  total += t.length;
}

const contenido = partes.join('\n');
return [{
  json: {
    url: escuela.url,
    dominio: escuela.dominio,
    lote: escuela.lote,
    contenido,
    caracteres: contenido.length,
    paginas_analizadas: usadas.join(' | '),
    tiene_contenido: contenido.replace(/### PÁGINA:.*\n/g, '').trim().length > 300,
    error_descarga: errorDescarga,
  },
}];
