// Convierte la respuesta de la IA en una fila del Data Table.
// Si añades una COLUMNA nueva a la tabla "escuelas_ele", añade su nombre aquí.
// (Todos los campos del prompt se guardan siempre en datos_json, tengan columna o no.)
const COLUMNAS = [
  'nombre_empresa', 'razon_social', 'cif_nif', 'direccion', 'ciudad', 'pais', 'email', 'telefono',
  'acreditaciones', 'acreditado_cervantes', 'modalidad', 'tipos_cursos', 'preparacion_dele_siele',
  'publico_objetivo', 'incluye_precios', 'matricula', 'excursiones', 'actividades_culturales',
  'alojamiento', 'alojamiento_tipos', 'otros_servicios', 'resumen', 'confianza',
];

const base = $('Unir contenido').first().json;
const entrada = $input.first().json;
const ahora = new Date().toISOString();

const fila = {
  url: base.url,
  dominio: base.dominio,
  lote: base.lote,
  paginas_analizadas: base.paginas_analizadas,
  fecha_analisis: ahora,
};

// 1) No se pudo descargar la web
if (!base.tiene_contenido) {
  return [{ json: { ...fila, estado: 'sin_contenido', error: base.error_descarga || 'No se obtuvo texto útil de la web. Prueba con el modo lector (Jina).' } }];
}

// 2) Leer el JSON devuelto por la IA
let datos = null;
let error = '';
if (entrada.error) {
  error = typeof entrada.error === 'string' ? entrada.error : (entrada.error.message || JSON.stringify(entrada.error));
} else {
  const bruto = entrada.output !== undefined ? entrada.output : entrada.text;
  if (bruto && typeof bruto === 'object') {
    datos = bruto;
  } else {
    let s = String(bruto || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
    try { datos = JSON.parse(s); } catch (e) { error = 'La IA no devolvió un JSON válido: ' + String(bruto || '').slice(0, 200); }
  }
}
if (!datos) {
  return [{ json: { ...fila, estado: 'error', error: error.slice(0, 500) } }];
}

// 3) Aplanar para las columnas
const SN = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (['si', 'sí', 'yes', 'true'].includes(s)) return 'si';
  if (['no', 'false'].includes(s)) return 'no';
  return 'no consta';
};
const plano = (v) => {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const t = v.map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : String(x))).filter(Boolean).join(' | ');
    return t || null;
  }
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'si' : 'no';
  return String(v);
};
const CAMPOS_SN = ['acreditado_cervantes', 'preparacion_dele_siele', 'excursiones', 'alojamiento', 'incluye_precios'];

for (const c of COLUMNAS) {
  fila[c] = CAMPOS_SN.includes(c) ? SN(datos[c]) : plano(datos[c]);
}
if (fila.incluye_precios === 'no consta') fila.incluye_precios = 'no';

// Precios: texto legible + precio mínimo
const precios = Array.isArray(datos.precios) ? datos.precios.filter((p) => p && typeof p === 'object') : [];
fila.precios = precios.length
  ? precios.map((p) => `${p.concepto || 'Precio'}: ${p.importe ?? '?'} ${p.moneda || ''}${p.unidad ? '/' + p.unidad : ''}`.trim()).join(' | ')
  : null;
const numericos = precios
  .map((p) => ({ v: Number(String(p.importe ?? '').replace(',', '.')), m: p.moneda }))
  .filter((x) => Number.isFinite(x.v) && x.v > 0);
if (numericos.length) {
  numericos.sort((a, b) => a.v - b.v);
  fila.precio_desde = numericos[0].v;
  fila.moneda = numericos[0].m || null;
  if (fila.incluye_precios !== 'si') fila.incluye_precios = 'si';
} else {
  fila.precio_desde = null;
  fila.moneda = null;
}

const mod = String(datos.modalidad || '').toLowerCase();
fila.modalidad = ['presencial', 'online', 'ambas'].includes(mod) ? mod : 'no consta';

fila.datos_json = JSON.stringify(datos);
fila.estado = 'ok';
fila.error = null;
return [{ json: fila }];
