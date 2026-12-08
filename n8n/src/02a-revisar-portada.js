// Comprueba si la portada se descargó bien. Si no (error, captcha, protección antirobots
// o casi sin texto porque la web está hecha con JavaScript), se repite con el lector Jina.
const escuela = $('Bucle escuelas').first().json;
const r = $input.first().json;
const raw = typeof r.data === 'string' ? r.data : '';
const texto = raw
  .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const BLOQUEO = /(sgcaptcha|captcha|cf-chl|just a moment|attention required|access denied|forbidden|bad gateway|service unavailable|enable javascript|habilita javascript|robot challenge|checking the site connection|verify you are human)/i;

let motivo = '';
if (r.error) motivo = 'error de descarga';
else if (texto.length < 1500) motivo = 'poco texto (' + texto.length + ' caracteres)';
else if (texto.length < 5000 && BLOQUEO.test(texto)) motivo = 'página de bloqueo o captcha';

return [{
  json: {
    data: raw,
    necesita_jina: !escuela.usar_jina && Boolean(motivo),
    motivo,
    jina_url: 'https://r.jina.ai/' + escuela.url,
  },
}];
