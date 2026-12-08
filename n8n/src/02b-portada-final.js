// Une las dos ramas (descarga directa o vía Jina) en un único resultado de portada.
const escuela = $('Bucle escuelas').first().json;
const r = $input.first().json;
const vieneDeJina = r.necesita_jina === undefined; // la rama Jina no trae este campo
const via = vieneDeJina || escuela.usar_jina ? 'jina' : 'directa';
return [{
  json: {
    data: typeof r.data === 'string' ? r.data : '',
    via,
    error: r.error ? String(r.error.message || JSON.stringify(r.error)).slice(0, 300) : '',
  },
}];
