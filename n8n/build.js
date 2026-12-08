/**
 * Genera los workflows de n8n (JSON importables) a partir de n8n/src.
 * Uso: npm run build:n8n
 * Solo hace falta si editas los archivos de n8n/src; los JSON ya generados están en n8n/.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SRC = path.join(__dirname, 'src');
const leer = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const uid = (s) => {
  // UUID estable (mismo nombre -> mismo id) para que los diffs sean limpios
  const h = crypto.createHash('sha1').update('escuelas-ele:' + s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const TABLA = 'escuelas_ele';
// Columnas del Data Table (todas texto salvo indicación)
const COLUMNAS_TABLA = [
  'url', 'dominio', 'estado', 'error',
  'nombre_empresa', 'razon_social', 'cif_nif', 'direccion', 'ciudad', 'pais', 'email', 'telefono',
  'acreditaciones', 'acreditado_cervantes', 'modalidad', 'tipos_cursos', 'preparacion_dele_siele', 'publico_objetivo',
  'incluye_precios', 'precios', ['precio_desde', 'number'], 'moneda', 'matricula',
  'excursiones', 'actividades_culturales', 'alojamiento', 'alojamiento_tipos', 'otros_servicios',
  'resumen', 'confianza', 'paginas_analizadas', 'lote', 'fecha_analisis', 'datos_json',
].map((c) => (Array.isArray(c) ? { name: c[0], type: c[1] } : { name: c, type: 'string' }));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const tablaRL = { __rl: true, mode: 'name', value: TABLA };

function httpNode(name, position, urlExpr = '={{ $json.fetch_url }}', pausa = 0) {
  return {
    parameters: {
      url: urlExpr,
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: 'User-Agent', value: UA },
          { name: 'Accept-Language', value: 'es-ES,es;q=0.9,en;q=0.8' },
          // Solo las usa Jina (r.jina.ai); el resto de webs las ignoran
          { name: 'X-With-Links-Summary', value: 'true' },
          { name: 'X-Retain-Images', value: 'none' },
        ],
      },
      options: {
        response: { response: { neverError: true, responseFormat: 'text', outputPropertyName: 'data' } },
        timeout: 45000,
        ...(pausa ? { batching: { batch: { batchSize: 1, batchInterval: pausa } } } : {}),
      },
    },
    id: uid(name),
    name,
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position,
    onError: 'continueRegularOutput',
    alwaysOutputData: true,
  };
}
const codeNode = (name, file, position, conUtils = false) => ({
  parameters: { jsCode: (conUtils ? leer('00-url-utils.js') : '') + leer(file) },
  id: uid(name),
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
});
const nota = (name, content, position, width, height, color) => ({
  parameters: { content, width, height, ...(color ? { color } : {}) },
  id: uid(name),
  name,
  type: 'n8n-nodes-base.stickyNote',
  typeVersion: 1,
  position,
});
const webhook = (name, method, p, responseMode, position) => ({
  parameters: { httpMethod: method, path: p, authentication: 'headerAuth', responseMode, options: {} },
  id: uid(name),
  name,
  type: 'n8n-nodes-base.webhook',
  typeVersion: 2,
  position,
  webhookId: uid('webhook:' + p),
});
const conn = (...pares) => {
  const c = {};
  for (const [from, to, outIndex = 0, type = 'main'] of pares) {
    c[from] = c[from] || {};
    c[from][type] = c[from][type] || [];
    while (c[from][type].length <= outIndex) c[from][type].push([]);
    c[from][type][outIndex].push({ node: to, type, index: 0 });
  }
  return c;
};

// ---------------------------------------------------------------------------
// Workflow 1: Escáner
// ---------------------------------------------------------------------------
const prompt = leer('prompt-sistema.md').trim();
const mensajeUsuario = [
  '=URL analizada: {{ $json.url }}',
  'Páginas descargadas: {{ $json.paginas_analizadas }}',
  '',
  '=== CONTENIDO DE LA WEB ===',
  '{{ $json.contenido }}',
  '=== FIN DEL CONTENIDO ===',
  '',
  'Devuelve solo el JSON con la plantilla indicada.',
].join('\n');

const escaner = {
  name: 'Escuelas ELE – Escáner',
  nodes: [
    nota('Nota: cómo funciona',
      '## Escuelas ELE – Escáner\n\nRecibe URLs desde la web, descarga la portada y hasta 7 subpáginas relevantes de cada escuela, y la IA extrae los datos. El resultado se guarda (upsert por `url`) en el Data Table **escuelas_ele**.\n\n**Para añadir campos:** edita el prompt del nodo **Extraer datos (IA)** (plantilla JSON). Los campos nuevos se guardan siempre en `datos_json` y se ven en la ficha de la web. Si además quieres una columna propia: créala en la tabla y añade su nombre a `COLUMNAS` en **Preparar fila**.\n\n**Cambiar de modelo:** sustituye el nodo **Claude** por otro modelo de chat (OpenAI, Gemini…).',
      [-40, -340], 620, 300),
    nota('Nota: crear tabla',
      '## 1º paso (solo una vez)\nPulsa **Execute workflow** sobre el disparador manual de abajo para crear el Data Table `escuelas_ele` con todas sus columnas.',
      [-40, 440], 460, 300, 6),
    webhook('Webhook escanear', 'POST', 'escuelas-ele/escanear', 'onReceived', [0, 100]),
    codeNode('Preparar URLs', '01-preparar-urls.js', [220, 100], true),
    {
      parameters: { options: {} },
      id: uid('Bucle escuelas'),
      name: 'Bucle escuelas',
      type: 'n8n-nodes-base.splitInBatches',
      typeVersion: 3,
      position: [440, 100],
    },
    httpNode('Descargar portada', [660, 200]),
    codeNode('Revisar portada', '02a-revisar-portada.js', [860, 200]),
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
          conditions: [{
            id: uid('cond-jina'),
            leftValue: '={{ $json.necesita_jina }}',
            rightValue: '',
            operator: { type: 'boolean', operation: 'true', singleValue: true },
          }],
          combinator: 'and',
        },
        options: {},
      },
      id: uid('¿Reintentar con Jina?'),
      name: '¿Reintentar con Jina?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2,
      position: [1060, 200],
    },
    httpNode('Portada vía Jina', [1260, 80], '={{ $json.jina_url }}'),
    codeNode('Portada final', '02b-portada-final.js', [1460, 200]),
    codeNode('Elegir subpáginas', '02-elegir-subpaginas.js', [1660, 200], true),
    httpNode('Descargar subpáginas', [1860, 200], '={{ $json.fetch_url }}', 1500),
    codeNode('Unir contenido', '03-unir-contenido.js', [2060, 200]),
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
          conditions: [{
            id: uid('cond-contenido'),
            leftValue: '={{ $json.tiene_contenido }}',
            rightValue: '',
            operator: { type: 'boolean', operation: 'true', singleValue: true },
          }],
          combinator: 'and',
        },
        options: {},
      },
      id: uid('¿Hay contenido?'),
      name: '¿Hay contenido?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2,
      position: [2260, 200],
    },
    {
      parameters: {
        promptType: 'define',
        text: mensajeUsuario,
        messages: { messageValues: [{ type: 'SystemMessagePromptTemplate', message: prompt }] },
      },
      id: uid('Extraer datos (IA)'),
      name: 'Extraer datos (IA)',
      type: '@n8n/n8n-nodes-langchain.chainLlm',
      typeVersion: 1.5,
      position: [2480, 100],
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 5000,
      onError: 'continueRegularOutput',
    },
    {
      parameters: {
        // Como expresión para que funcione en todas las versiones del nodo
        model: '=claude-sonnet-5-5',
        options: { maxTokensToSample: 8000, temperature: 0 },
      },
      id: uid('Claude'),
      name: 'Claude',
      type: '@n8n/n8n-nodes-langchain.lmChatAnthropic',
      typeVersion: 1,
      position: [2480, 320],
    },
    codeNode('Preparar fila', '04-preparar-fila.js', [2760, 200]),
    {
      parameters: {
        resource: 'row',
        operation: 'upsert',
        dataTableId: tablaRL,
        matchType: 'allConditions',
        filters: { conditions: [{ keyName: 'url', condition: 'eq', keyValue: '={{ $json.url }}' }] },
        columns: {
          mappingMode: 'autoMapInputData',
          value: {},
          matchingColumns: [],
          schema: [],
          attemptToConvertTypes: false,
          convertFieldsToString: false,
        },
        options: {},
      },
      id: uid('Guardar en Data Table'),
      name: 'Guardar en Data Table',
      type: 'n8n-nodes-base.dataTable',
      typeVersion: 1,
      position: [2980, 200],
    },
    {
      parameters: {},
      id: uid('Crear tabla (ejecutar una vez)'),
      name: 'Crear tabla (ejecutar una vez)',
      type: 'n8n-nodes-base.manualTrigger',
      typeVersion: 1,
      position: [0, 600],
    },
    {
      parameters: {
        resource: 'table',
        operation: 'create',
        tableName: TABLA,
        columns: { column: COLUMNAS_TABLA },
        options: { createIfNotExists: true },
      },
      id: uid('Crear Data Table escuelas_ele'),
      name: 'Crear Data Table escuelas_ele',
      type: 'n8n-nodes-base.dataTable',
      typeVersion: 1,
      position: [240, 600],
    },
  ],
  connections: {
    ...conn(
      ['Webhook escanear', 'Preparar URLs'],
      ['Preparar URLs', 'Bucle escuelas'],
      ['Bucle escuelas', 'Descargar portada', 1],
      ['Descargar portada', 'Revisar portada'],
      ['Revisar portada', '¿Reintentar con Jina?'],
      ['¿Reintentar con Jina?', 'Portada vía Jina', 0],
      ['¿Reintentar con Jina?', 'Portada final', 1],
      ['Portada vía Jina', 'Portada final'],
      ['Portada final', 'Elegir subpáginas'],
      ['Elegir subpáginas', 'Descargar subpáginas'],
      ['Descargar subpáginas', 'Unir contenido'],
      ['Unir contenido', '¿Hay contenido?'],
      ['¿Hay contenido?', 'Extraer datos (IA)', 0],
      ['¿Hay contenido?', 'Preparar fila', 1],
      ['Extraer datos (IA)', 'Preparar fila'],
      ['Preparar fila', 'Guardar en Data Table'],
      ['Guardar en Data Table', 'Bucle escuelas'],
      ['Crear tabla (ejecutar una vez)', 'Crear Data Table escuelas_ele'],
    ),
    Claude: { ai_languageModel: [[{ node: 'Extraer datos (IA)', type: 'ai_languageModel', index: 0 }]] },
  },
  settings: { executionOrder: 'v1' },
  pinData: {},
};

// ---------------------------------------------------------------------------
// Workflow 2: API de lectura / borrado para la web
// ---------------------------------------------------------------------------
const api = {
  name: 'Escuelas ELE – API web',
  nodes: [
    nota('Nota: API',
      '## Escuelas ELE – API web\nDevuelve a la web el contenido del Data Table `escuelas_ele` y permite borrar filas. Ambos webhooks usan la misma credencial **Header Auth** que el escáner.',
      [-40, -220], 520, 180),
    webhook('Webhook listar', 'GET', 'escuelas-ele/listar', 'responseNode', [0, 0]),
    {
      parameters: {
        resource: 'row',
        operation: 'get',
        dataTableId: tablaRL,
        returnAll: true,
        orderBy: true,
        orderByColumn: 'updatedAt',
        orderByDirection: 'DESC',
      },
      id: uid('Leer Data Table'),
      name: 'Leer Data Table',
      type: 'n8n-nodes-base.dataTable',
      typeVersion: 1,
      position: [240, 0],
      alwaysOutputData: true,
    },
    {
      parameters: { respondWith: 'allIncomingItems', options: {} },
      id: uid('Responder listado'),
      name: 'Responder listado',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [480, 0],
    },
    webhook('Webhook borrar', 'POST', 'escuelas-ele/borrar', 'responseNode', [0, 260]),
    {
      parameters: {
        resource: 'row',
        operation: 'deleteRows',
        dataTableId: tablaRL,
        matchType: 'allConditions',
        filters: { conditions: [{ keyName: 'url', condition: 'eq', keyValue: '={{ $json.body.url }}' }] },
        options: {},
      },
      id: uid('Borrar fila'),
      name: 'Borrar fila',
      type: 'n8n-nodes-base.dataTable',
      typeVersion: 1,
      position: [240, 260],
      alwaysOutputData: true,
    },
    {
      parameters: { respondWith: 'json', responseBody: '={{ { "ok": true } }}', options: {} },
      id: uid('Responder borrado'),
      name: 'Responder borrado',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [480, 260],
      executeOnce: true,
    },
  ],
  connections: conn(
    ['Webhook listar', 'Leer Data Table'],
    ['Leer Data Table', 'Responder listado'],
    ['Webhook borrar', 'Borrar fila'],
    ['Borrar fila', 'Responder borrado'],
  ),
  settings: { executionOrder: 'v1' },
  pinData: {},
};

fs.writeFileSync(path.join(__dirname, 'escuelas-ele-escaner.json'), JSON.stringify(escaner, null, 2) + '\n');
fs.writeFileSync(path.join(__dirname, 'escuelas-ele-api.json'), JSON.stringify(api, null, 2) + '\n');
fs.writeFileSync(path.join(__dirname, 'columnas-tabla.json'), JSON.stringify(COLUMNAS_TABLA, null, 2) + '\n');
console.log('Workflows generados en', __dirname);
