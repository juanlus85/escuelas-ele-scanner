/**
 * Escuelas ELE Scanner
 * Web protegida con contraseña que envía URLs de escuelas de español a n8n
 * (que las rastrea y extrae datos con IA) y muestra los resultados guardados
 * en un Data Table de n8n.
 *
 * Archivo de arranque para Plesk (Node.js / Passenger): app.js
 */
'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const CFG = {
  password: String(process.env.APP_PASSWORD || '').trim(),
  port: Number(process.env.PORT) || 3000,
  n8nBase: String(process.env.N8N_BASE_URL || '').replace(/\/+$/, ''),
  pathEscanear: process.env.N8N_PATH_ESCANEAR || '/webhook/escuelas-ele/escanear',
  pathListar: process.env.N8N_PATH_LISTAR || '/webhook/escuelas-ele/listar',
  pathBorrar: process.env.N8N_PATH_BORRAR || '/webhook/escuelas-ele/borrar',
  headerName: process.env.N8N_HEADER_NAME || 'X-Api-Key',
  webhookKey: process.env.N8N_WEBHOOK_KEY || '',
  maxUrls: Number(process.env.MAX_URLS_POR_LOTE) || 300,
};

if (!CFG.password) {
  console.error('ERROR: falta APP_PASSWORD en el archivo .env');
}

function loadSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA_DIR, '.session-secret');
  try {
    return fs.readFileSync(f, 'utf8').trim();
  } catch (_) {
    const s = crypto.randomBytes(32).toString('hex');
    try { fs.writeFileSync(f, s, { mode: 0o600 }); } catch (_) { /* sin persistencia */ }
    return s;
  }
}
const SESSION_SECRET = loadSessionSecret();
const SESSION_HOURS = 12;
const COOKIE = 'ele_sess';

// ---------------------------------------------------------------------------
// Sesión: cookie firmada con HMAC (sin dependencias extra)
// ---------------------------------------------------------------------------
function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}
function makeToken() {
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  const payload = `${exp}.${crypto.randomBytes(8).toString('hex')}`;
  return `${payload}.${sign(payload)}`;
}
function validToken(token) {
  if (!token) return false;
  const i = token.lastIndexOf('.');
  if (i < 0) return false;
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = sign(payload);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(payload.split('.')[0]) > Date.now();
}
function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function isSecure(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

// Limitador sencillo de intentos de login (la contraseña es corta)
const attempts = new Map(); // ip -> { n, until }
function loginBlocked(ip) {
  const a = attempts.get(ip);
  return a && a.until && a.until > Date.now();
}
function loginFailed(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  a.n += 1;
  if (a.n >= 5) { a.until = Date.now() + 10 * 60 * 1000; a.n = 0; }
  attempts.set(ip, a);
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function normalizarUrl(u) {
  let s = String(u || '').trim().replace(/^["'<(]+|[>"')]+$/g, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (!/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return null;
    s = 'https://' + s;
  }
  try {
    const p = new URL(s);
    if (!/^https?:$/.test(p.protocol) || !p.hostname.includes('.')) return null;
    p.hash = '';
    return p.toString();
  } catch (_) {
    return null;
  }
}

const LOTES_FILE = path.join(DATA_DIR, 'lotes.json');
function leerLotes() {
  try { return JSON.parse(fs.readFileSync(LOTES_FILE, 'utf8')); } catch (_) { return []; }
}
function guardarLote(lote) {
  const lotes = leerLotes();
  lotes.unshift(lote);
  fs.writeFileSync(LOTES_FILE, JSON.stringify(lotes.slice(0, 200), null, 2));
}

function n8nConfigurado() {
  return Boolean(CFG.n8nBase && !/tudominio\.com/.test(CFG.n8nBase) && CFG.webhookKey);
}

async function llamarN8n(ruta, { method = 'GET', body, timeoutMs = 30000 } = {}) {
  if (!n8nConfigurado()) {
    const e = new Error('n8n no está configurado: revisa N8N_BASE_URL y N8N_WEBHOOK_KEY en .env');
    e.status = 503;
    throw e;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(CFG.n8nBase + ruta, {
      method,
      headers: {
        [CFG.headerName]: CFG.webhookKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok) {
      const e = new Error(`n8n respondió ${res.status}: ${typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`);
      e.status = 502;
      throw e;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('n8n no respondió a tiempo');
      e.status = 504;
      throw e;
    }
    if (!err.status) err.status = 502;
    throw err;
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

const PUBLIC = path.join(__dirname, 'web'); // interfaz (no es la raíz del documento de Plesk)

// --- Login ---
app.get('/login', (req, res) => res.sendFile(path.join(PUBLIC, 'login.html')));
app.get('/styles.css', (req, res) => res.sendFile(path.join(PUBLIC, 'styles.css')));

app.post('/login', (req, res) => {
  const ip = req.ip;
  if (loginBlocked(ip)) return res.redirect('/login?e=bloqueado');
  const pass = String((req.body && req.body.password) || '');
  const ok = CFG.password &&
    pass.length === CFG.password.length &&
    crypto.timingSafeEqual(Buffer.from(pass), Buffer.from(CFG.password));
  if (!ok) {
    loginFailed(ip);
    return res.redirect('/login?e=1');
  }
  attempts.delete(ip);
  const parts = [
    `${COOKIE}=${encodeURIComponent(makeToken())}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_HOURS * 3600}`,
  ];
  if (isSecure(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
  res.redirect('/');
});

app.post('/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.redirect('/login');
});

// --- A partir de aquí, todo requiere sesión ---
app.use((req, res, next) => {
  if (validToken(getCookie(req, COOKIE))) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Sesión caducada' });
  return res.redirect('/login');
});

app.use(express.static(PUBLIC, { index: 'index.html' }));

app.get('/api/estado', (req, res) => {
  res.json({ n8n: n8nConfigurado(), maxUrls: CFG.maxUrls });
});

// Enviar URLs a n8n para su análisis
app.post('/api/escanear', async (req, res) => {
  try {
    const entrada = Array.isArray(req.body.urls) ? req.body.urls : String(req.body.urls || '').split(/[\s,;]+/);
    const vistos = new Set();
    const urls = [];
    const descartadas = [];
    for (const u of entrada) {
      if (!String(u || '').trim()) continue;
      const n = normalizarUrl(u);
      if (!n) { descartadas.push(String(u).slice(0, 200)); continue; }
      if (vistos.has(n)) continue;
      vistos.add(n);
      urls.push(n);
    }
    if (!urls.length) return res.status(400).json({ error: 'No hay URLs válidas', descartadas });
    if (urls.length > CFG.maxUrls) {
      return res.status(400).json({ error: `Máximo ${CFG.maxUrls} URLs por envío (has enviado ${urls.length})` });
    }
    const lote = {
      id: new Date().toISOString().replace(/[:.]/g, '-'),
      fecha: new Date().toISOString(),
      usar_jina: Boolean(req.body.usar_jina),
      urls,
    };
    await llamarN8n(CFG.pathEscanear, {
      method: 'POST',
      body: { urls, lote: lote.id, usar_jina: lote.usar_jina },
    });
    guardarLote(lote);
    res.json({ ok: true, lote: lote.id, enviadas: urls.length, descartadas });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Leer el Data Table (a través del webhook de lectura de n8n)
app.get('/api/escuelas', async (req, res) => {
  try {
    const data = await llamarN8n(CFG.pathListar, { method: 'GET' });
    let filas = Array.isArray(data) ? data : (data && Array.isArray(data.data) ? data.data : []);
    filas = filas
      .map((f) => (f && f.json ? f.json : f))
      .filter((f) => f && typeof f === 'object' && f.url);
    res.json({ filas });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/borrar', async (req, res) => {
  try {
    const url = String(req.body.url || '');
    if (!url) return res.status(400).json({ error: 'Falta url' });
    await llamarN8n(CFG.pathBorrar, { method: 'POST', body: { url } });
    descartar([url]);
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// URLs que el usuario ha quitado de la lista de pendientes (clave -> fecha)
const DESC_FILE = path.join(DATA_DIR, 'descartadas.json');
function leerDescartadas() {
  try { return JSON.parse(fs.readFileSync(DESC_FILE, 'utf8')); } catch (_) { return {}; }
}
function clave(u) {
  return String(u || '').trim().toLowerCase().replace(/^https?:\/\/(www\d?\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}
function descartar(urls) {
  const d = leerDescartadas();
  const ahora = new Date().toISOString();
  for (const u of urls) if (u) d[clave(u)] = ahora;
  // conservar solo las de los últimos 7 días
  const limite = Date.now() - 7 * 24 * 3600 * 1000;
  for (const k of Object.keys(d)) if (new Date(d[k]).getTime() < limite) delete d[k];
  fs.writeFileSync(DESC_FILE, JSON.stringify(d, null, 2));
}

app.post('/api/pendientes/descartar', (req, res) => {
  const urls = Array.isArray(req.body.urls) ? req.body.urls : [];
  descartar(urls);
  res.json({ ok: true, descartadas: urls.length });
});

app.get('/api/lotes', (req, res) => {
  res.json({ lotes: leerLotes().slice(0, 50), descartadas: leerDescartadas() });
});

app.listen(CFG.port, () => {
  console.log(`Escuelas ELE Scanner escuchando en el puerto ${CFG.port}`);
  if (!n8nConfigurado()) console.log('Aviso: n8n aún no está configurado en .env');
});
