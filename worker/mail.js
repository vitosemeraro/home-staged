// staged.ai – email di accesso con il marchio staged.ai (17/12/2026).
// Cloudflare Worker "staged-mail" (https://staged-mail.cfdist2.workers.dev).
// Il sito chiede qui il link di accesso: il Worker lo genera con Firebase Auth (account di servizio)
// e lo manda con Brevo da noreply@home-staged.ai in una mail curata, con bottone e testo IT/EN.
// Se manca un segreto o qualcosa fallisce risponde 503 e il sito ripiega sulla mail standard di Firebase,
// quindi nessuno resta senza link.
// Non salva nulla: nessun database, nessun log di indirizzi.
// Segreti (impostati su Cloudflare, mai nel repository):
//   FIREBASE_SA    JSON dell'account di servizio del progetto staged-ai (firebase-adminsdk)
//   BREVO_API_KEY  chiave API v3 di Brevo (dominio home-staged.ai già autenticato con DKIM brevo1/brevo2)
// POST /login-link {"email":"…","url":"https://home-staged.ai/app.html?bootstrap=…","lang":"it"|"en"} → 204 | 4xx | 503

const ORIGINS = ['https://home-staged.ai', 'https://www.home-staged.ai', 'https://staged-ai.web.app', 'https://staged-ai.firebaseapp.com'];
const URL_OK = /^https:\/\/(www\.)?home-staged\.ai\/|^https:\/\/staged-ai(--[a-z0-9-]+)?\.web\.app\//;
const PROJECT = 'staged-ai';
const FROM = { email: 'noreply@home-staged.ai', name: 'staged.ai' };
const LIMIT_IP = 6, LIMIT_EMAIL = 3, WINDOW_S = 3600;

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return ORIGINS.includes(o) || /^https:\/\/staged-ai--[a-z0-9-]+\.web\.app$/.test(o)
    ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' }
    : {};
}
const reply = (req, status, body) => new Response(body ? JSON.stringify(body) : null,
  { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(req) } });

// ── limite di invii (contatori nella cache del Worker, chiavi anonime) ──
async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}
async function overLimit(kind, raw, max) {
  const key = new Request('https://staged-mail.limit/' + kind + '/' + await sha(raw));
  const hit = await caches.default.match(key);
  const n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
  if (n >= max) return true;
  await caches.default.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=' + WINDOW_S } }));
  return false;
}

// ── token Google dall'account di servizio (JWT RS256) ──
let cachedToken = null, cachedExp = 0;
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = (s) => b64url(new TextEncoder().encode(s));
async function googleToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedExp - 120 > now) return cachedToken;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const head = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlStr(JSON.stringify({
    iss: sa.client_email, sub: sa.client_email, aud: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform',
    iat: now, exp: now + 3600,
  }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + claim + '.' + b64url(sig),
  });
  if (!r.ok) throw new Error('token ' + r.status);
  const j = await r.json();
  cachedToken = j.access_token; cachedExp = now + (j.expires_in || 3600);
  return cachedToken;
}
async function signInLink(env, email, url) {
  const sa = JSON.parse(env.FIREBASE_SA);
  const tok = await googleToken(sa);
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/projects/' + PROJECT + '/accounts:sendOobCode', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify({ requestType: 'EMAIL_SIGNIN', email, continueUrl: url, canHandleCodeInApp: true, returnOobLink: true }),
  });
  if (!r.ok) throw new Error('oob ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return (await r.json()).oobLink;
}

// ── la mail ──
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  it: {
    subject: 'Il tuo accesso a staged.ai',
    pre: 'Apri il tuo progetto e usa i 10 crediti gratis.',
    title: 'Il tuo progetto ti aspetta',
    intro: 'Hai chiesto di accedere a staged.ai con questo indirizzo. Clicca il bottone: si apre l\'app con la stanza che hai provato in home e <b>10 crediti gratis</b> per continuare. Nessuna password.',
    cta: 'Apri il mio progetto →',
    what: 'Con i 10 crediti puoi:',
    items: ['arredare e rinnovare tutte le stanze dell\'appartamento', 'svuotare una stanza o ritoccare le foto dell\'annuncio', 'avere interventi e costi stimati per la tua città'],
    alt: 'Se il bottone non funziona, copia questo link nel browser:',
    once: 'Il link vale una sola volta e solo per questo indirizzo.',
    foot: 'Hai ricevuto questa mail perché qualcuno ha chiesto un accesso a staged.ai con il tuo indirizzo. Se non sei stato tu, ignorala: senza il clic non succede nulla.',
    site: 'https://home-staged.ai/',
  },
  en: {
    subject: 'Your staged.ai sign-in link',
    pre: 'Open your project and use your 10 free credits.',
    title: 'Your project is waiting',
    intro: 'You asked to sign in to staged.ai with this address. Click the button: the app opens with the room you tried on the homepage and <b>10 free credits</b> to keep going. No password.',
    cta: 'Open my project →',
    what: 'With your 10 credits you can:',
    items: ['furnish and renovate every room of the apartment', 'empty a room or retouch your listing photos', 'get suggested works and costs for your city'],
    alt: 'If the button does not work, paste this link into your browser:',
    once: 'The link works once, and only for this address.',
    foot: 'You received this email because someone asked to sign in to staged.ai with your address. If it wasn\'t you, just ignore it: nothing happens without the click.',
    site: 'https://home-staged.ai/en/',
  },
};
function mailHtml(t, link) {
  const L = esc(link);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.subject)}</title></head>
<body style="margin:0;padding:0;background:#FAF8F4;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(t.pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF8F4;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFDF9;border:1px solid #E7E0D1;border-radius:14px;">
<tr><td style="padding:28px 32px 8px;">
  <a href="${t.site}" style="text-decoration:none;"><img src="https://home-staged.ai/assets/img/logo.png" width="36" height="36" alt="" style="vertical-align:middle;border-radius:8px;border:0;">
  <span style="font-family:Georgia,'Times New Roman',serif;font-size:22px;color:#221D15;vertical-align:middle;padding-left:8px;">staged<span style="color:#946E32;">.ai</span></span></a>
</td></tr>
<tr><td style="padding:16px 32px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#221D15;">
  <h1 style="font-family:Georgia,'Times New Roman',serif;font-weight:normal;font-size:28px;line-height:1.2;margin:0 0 14px;">${esc(t.title)}</h1>
  <p style="font-size:16px;line-height:1.55;color:#5C5347;margin:0 0 26px;">${t.intro}</p>
  <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:#C9A86C;">
    <a href="${L}" style="display:inline-block;padding:15px 30px;font-size:16px;font-weight:600;color:#221D15;text-decoration:none;border-radius:999px;">${esc(t.cta)}</a>
  </td></tr></table>
  <p style="font-size:13px;color:#5C5347;margin:12px 0 0;">${esc(t.once)}</p>
</td></tr>
<tr><td style="padding:26px 32px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <div style="background:#F4F0E7;border-radius:10px;padding:16px 20px;">
    <p style="font-size:14px;font-weight:600;color:#221D15;margin:0 0 8px;">${esc(t.what)}</p>
    ${t.items.map(i => `<p style="font-size:14px;line-height:1.5;color:#5C5347;margin:0 0 4px;"><span style="color:#946E32;">✓</span>&nbsp; ${esc(i)}</p>`).join('')}
  </div>
</td></tr>
<tr><td style="padding:22px 32px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <p style="font-size:12px;color:#5C5347;margin:0 0 6px;">${esc(t.alt)}</p>
  <p style="font-size:12px;word-break:break-all;margin:0;"><a href="${L}" style="color:#946E32;">${L}</a></p>
</td></tr>
</table>
<p style="max-width:560px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#8A8174;margin:18px auto 0;padding:0 16px;">${esc(t.foot)}<br><a href="${t.site}" style="color:#946E32;">home-staged.ai</a></p>
</td></tr></table></body></html>`;
}
function mailText(t, link) {
  return [t.title, '', t.intro.replace(/<[^>]+>/g, ''), '', t.cta.replace(' →', '') + ': ' + link, '', t.once, '', t.what, ...t.items.map(i => '- ' + i), '', t.foot, t.site].join('\n');
}
async function sendBrevo(env, to, t, link) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'Content-Type': 'application/json', accept: 'application/json', 'api-key': env.BREVO_API_KEY },
    body: JSON.stringify({ sender: FROM, to: [{ email: to }], subject: t.subject, htmlContent: mailHtml(t, link), textContent: mailText(t, link), tags: ['login-link'] }),
  });
  if (!r.ok) throw new Error('brevo ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

async function loginLink(req, env) {
  if (!cors(req)['Access-Control-Allow-Origin']) return reply(req, 403, { error: 'origin' });
  if (!env.FIREBASE_SA || !env.BREVO_API_KEY) return reply(req, 503, { fallback: true });
  let j;
  try { j = JSON.parse((await req.text()).slice(0, 4000)); } catch { return reply(req, 400, { error: 'json' }); }
  const email = String(j.email || '').trim().toLowerCase();
  const url = String(j.url || '');
  if (!/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(email)) return reply(req, 400, { error: 'email' });
  if (!URL_OK.test(url) || url.length > 600) return reply(req, 400, { error: 'url' });
  const ip = req.headers.get('CF-Connecting-IP') || '';
  if (await overLimit('ip', ip, LIMIT_IP) || await overLimit('em', email, LIMIT_EMAIL)) return reply(req, 429, { error: 'limit' });
  const t = j.lang === 'en' ? T.en : T.it;
  try {
    const link = await signInLink(env, email, url);
    await sendBrevo(env, email, t, link);
    return reply(req, 204);
  } catch (e) {
    console.log('[login-link] ' + (e && e.message));  // nessun indirizzo nei log
    return reply(req, 503, { fallback: true });
  }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    if (u.pathname === '/login-link' && req.method === 'POST') return loginLink(req, env);
    if (u.pathname === '/preview' && req.method === 'GET') {  // anteprima della mail con un link finto, per i controlli grafici
      const t = u.searchParams.get('lang') === 'en' ? T.en : T.it;
      return new Response(mailHtml(t, 'https://home-staged.ai/app.html?esempio=1'), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return new Response('staged-mail', { status: 404 });
  },
};
