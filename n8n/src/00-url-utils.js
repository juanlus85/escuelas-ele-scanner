// --- Utilidades de URL (el entorno de código de n8n no incluye la clase URL) ---
function parseUrl(s) {
  const m = /^(https?):\/\/([^\/?#\s]+)([^?#\s]*)(\?[^#\s]*)?/i.exec(String(s || '').trim());
  if (!m) return null;
  const host = m[2].toLowerCase().replace(/:(80|443)$/, '');
  if (!host.includes('.')) return null;
  return { protocol: m[1].toLowerCase(), host, path: m[3] || '/', search: m[4] && m[4] !== '?' ? m[4] : '' };
}
function urlStr(u) { return u.protocol + '://' + u.host + u.path + u.search; }
function normPath(p) {
  const out = [];
  const segs = p.split('/');
  segs.forEach((seg, i) => {
    if (seg === '..') { if (out.length > 1) out.pop(); }
    else if (seg !== '.' || i === segs.length - 1) out.push(seg === '.' ? '' : seg);
  });
  let r = out.join('/');
  if (!r.startsWith('/')) r = '/' + r;
  return r;
}
function resolveUrl(href, base) {
  href = String(href || '').trim().replace(/&amp;/g, '&').split('#')[0];
  if (!href) return null;
  if (/^https?:\/\//i.test(href)) return parseUrl(href);
  if (href.startsWith('//')) return parseUrl(base.protocol + ':' + href);
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null; // mailto:, tel:, javascript:…
  const qi = href.indexOf('?');
  const p = qi >= 0 ? href.slice(0, qi) : href;
  const search = qi >= 0 && href.length > qi + 1 ? href.slice(qi) : '';
  let path;
  if (p.startsWith('/')) path = p;
  else if (p === '') path = base.path;
  else path = base.path.replace(/[^\/]*$/, '') + p;
  return { protocol: base.protocol, host: base.host, path: normPath(path), search };
}
// --- Fin utilidades ---

