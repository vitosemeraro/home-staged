// staged.ai – contatore anonimo dei clic verso l'app, delle iscrizioni e delle richieste di contatto (20/11/2026).
// Cloudflare Worker "staged-ev" (https://staged-ev.cfdist2.workers.dev), stesso schema di trullo-ev.
// Non usa cookie e non salva IP, user agent o altri dati personali: solo minuto, evento, pagina, lingua e sorgente.
// Conta anche chi rifiuta i cookie, mentre GA4 parte solo dopo "Accetta".
// Binding (impostato su Cloudflare, mai nel repository):
//   DB  D1 "staged-events"  tabella events (ts, e, p, l, s, v)
// POST /ev        {"e":"view"|"click_app","p":"/guide/…","l":"it","s":"hero"}  → 204
// GET  /ev-stats  ?days=35  → {"since":"AAAA-MM-GG","rows":[{day,e,p,l,s,n,v}]}

const EVENTS = ['view', 'click_app', 'sign_up', 'generate_lead', 'contact_email',  // 'view' dal 25/11/2026: una riga per pagina vista
  // Prove nello studio della home (04/12/2026): foto caricata, generazione avviata/riuscita/fallita, limite gratuito raggiunto
  'home_upload', 'home_generate_start', 'home_generate_success', 'home_generate_fail', 'home_quota_exceeded',
  // Invito a registrarsi visto nello studio della home (14/12/2026, consiglio staged-20261213-4)
  'home_register_view',
  // Studio della home entrato nello schermo, una volta per visita (15/12/2026, consiglio staged-20261214-3)
  'home_studio_view',
  // Stanza di esempio scelta nello studio al posto del caricamento (25/12/2026, consiglio staged-20261224-2)
  'home_sample_pick',
  // Dentro l'app (09/12/2026, app.html window.appEv): foto caricata, generazione avviata/riuscita/fallita, nuovo account
  'app_upload', 'app_generate_start', 'app_generate_success', 'app_generate_fail', 'app_sign_up'];
const ORIGINS = ['https://home-staged.ai', 'https://www.home-staged.ai', 'https://staged-ai.web.app', 'https://staged-ai.firebaseapp.com'];

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return ORIGINS.includes(o) ? { 'Access-Control-Allow-Origin': o, 'Vary': 'Origin' } : {};
}

async function ev(req, env, ctx) {
  const none = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...cors(req) } });
  if (req.method !== 'POST' || !env.DB) return none;
  if (/bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(req.headers.get('User-Agent') || '')) return none;
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.includes(o)) return none;
  let j;
  try { j = JSON.parse((await req.text()).slice(0, 2000)); } catch { return none; }
  if (!j || !EVENTS.includes(j.e)) return none;
  const clean = (v, n) => String(v ?? '').replace(/[^A-Za-z0-9/\-_.:%]/g, '').slice(0, n);
  const p = clean(j.p, 160);
  if (!p.startsWith('/')) return none;
  const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const l = clean(j.l, 8), s = clean(j.s, 40);
  // home_studio_view (21/12/2026, consiglio staged-20261221-2): dal 15/12 arrivava a coppie nello stesso minuto
  // (11 coppie su 24 eventi), perché la home viene caricata due volte di fila (anche 'view' è doppio, orari
  // regolari): una sola riga per evento, pagina, lingua, sorgente e minuto.
  // 'view' (28/12/2026, consiglio staged-20261228-1): il bot non dichiara navigator.webdriver e manda ancora
  // 2 'view' nello stesso minuto sulla home IT (24-28/12) e 4 da bing.com su una guida EN (27/12): stessa regola.
  const dedup = j.e === 'home_studio_view' || j.e === 'view';
  const sql = dedup
    ? 'INSERT INTO events (ts, e, p, l, s, v) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM events WHERE ts = ? AND e = ? AND p = ? AND l = ? AND s = ?)'
    : 'INSERT INTO events (ts, e, p, l, s, v) VALUES (?, ?, ?, ?, ?, ?)';
  const args = dedup ? [ts, j.e, p, l, s, 0, ts, j.e, p, l, s] : [ts, j.e, p, l, s, 0];
  ctx.waitUntil(env.DB.prepare(sql).bind(...args).run().catch(() => {}));
  return none;
}

async function evStats(url, env) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  const days = Math.max(1, Math.min(120, parseInt(url.searchParams.get('days') || '35', 10) || 35));
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    'SELECT substr(ts,1,10) AS day, e, p, l, s, COUNT(*) AS n, SUM(v) AS v FROM events WHERE ts >= ? GROUP BY day, e, p, l, s'
  ).bind(since).all();
  return new Response(JSON.stringify({ since, rows: results }), { headers: h });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors(req), 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (url.pathname === '/ev') return ev(req, env, ctx);
    if (url.pathname === '/ev-stats') return evStats(url, env);
    return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
  }
};
