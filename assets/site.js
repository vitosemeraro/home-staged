/* ============================================================
   staged.ai — site interactions
   Reveal lens · split dissolve · scroll reveal · single-select ·
   mobile nav · cookie consent (GTM/Clarity/GA4 gated) · Formspree
   Italian primary, English under /en/ (lang read from <html lang>).
   ============================================================ */
(function () {
  'use strict';

  /* GA4 events: gtag sends only after consent (consent.js sets window.ccLoaded).
     Key events in GA4: generate_lead, sign_up, contact_email. */
  /* Contatore anonimo (20/11/2026, worker/ev.js = Worker Cloudflare "staged-ev"):
     click_app, sign_up, generate_lead e contact_email partono anche senza consenso ai cookie,
     perché non usano cookie e non mandano dati personali (solo evento, pagina, lingua e sorgente). */
  var EV = 'https://staged-ev.cfdist2.workers.dev/ev';
  /* 'view' (25/11/2026): una riga per pagina vista, con la sorgente (utm_source o sito di provenienza),
     per avere il tasso visite → clic app anche senza cookie. Solo sui domini veri, non in locale. */
  /* Studio della home (04/12/2026, consiglio staged-20261204-3): 'Prova ora — gratis' porta allo studio
     in pagina (#studio), non ad app.html, quindi contiamo anche le prove: foto caricata, generazione
     avviata/riuscita/fallita e limite gratuito raggiunto (assets/studio.js, funzione track). */
  var EV_NAMES = { view: 1, click_app: 1, sign_up: 1, generate_lead: 1, contact_email: 1,
    home_upload: 1, home_generate_start: 1, home_generate_success: 1, home_generate_fail: 1, home_quota_exceeded: 1,
    home_register_view: 1,
    home_sample_pick: 1,  // stanza di esempio scelta nello studio (25/12/2026, consiglio staged-20261224-2)
    home_studio_view: 1 };  // studio della home entrato nello schermo, una volta per visita (15/12/2026, consiglio staged-20261214-3)  // invito "10 crediti gratis" visto nello studio (14/12/2026, consiglio staged-20261213-4)
  function evCount(name, params) {
    if (!EV_NAMES[name]) return;
    /* Browser automatici (21/12/2026, consiglio staged-20261221-2): la home arrivava due volte di fila a orari
       regolari (view + home_studio_view doppi): navigator.webdriver è vero solo nei browser pilotati da script. */
    if (navigator.webdriver) return;
    try {
      var p = params || {};
      var body = JSON.stringify({ e: name, p: location.pathname, l: document.documentElement.lang || '', s: String(p.cta || p.method || p.form || p.src || '').slice(0, 40) });
      if (navigator.sendBeacon) navigator.sendBeacon(EV, new Blob([body], { type: 'text/plain' }));
      else fetch(EV, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' });
    } catch (e) {}
  }
  function evSource() {
    var u = (location.search.match(/[?&]utm_source=([^&#]*)/) || [])[1];
    if (u) { try { return decodeURIComponent(u); } catch (e) { return u; } }
    try { var r = document.referrer && new URL(document.referrer).hostname; return r && r !== location.hostname ? r.replace(/^www\./, '') : ''; } catch (e) { return ''; }
  }
  if (/(^|\.)home-staged\.ai$|^staged-ai\.(web\.app|firebaseapp\.com)$/.test(location.hostname)) evCount('view', { src: evSource() });
  window.hsEvent = function (name, params) {
    evCount(name, params);
    if (!window.ccLoaded || !window.gtag) return;
    try { window.gtag('event', name, params || {}); } catch (e) {}
  };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (h.indexOf('mailto:') === 0) window.hsEvent('contact_email', { link_url: h });
    else if (/(^|\/)app\.html/.test(h)) window.hsEvent('click_app', { cta: a.getAttribute('data-event') || 'link' });
    /* Task force 18/12/2026: i bottoni delle guide portano allo studio della home (#studio, prova senza account)
       invece che ad app.html (schermata di accesso): 3 click_app dalle guide in 28 giorni, 0 prove nell'app.
       Restano contati come click_app, con la cta (data-event) come sorgente. */
    else if (/#studio$/.test(h) && /^seo_cta/.test(a.getAttribute('data-event') || '')) window.hsEvent('click_app', { cta: a.getAttribute('data-event') });
  }, true);

  var EN = document.documentElement.lang === 'en';
  var CONTACT_URL = 'https://staged-mail.cfdist2.workers.dev/contatto';

  /* ---------- analytics IDs (README §13) ---------- */
  var GTM_ID = 'GTM-MX9H34XN';      // tag manager (Clarity/other tags)
  var GA4_ID = 'G-0QMKLSND59';      // GA4 property for the institutional site
  var CLARITY_ID = 'wifg72oiw0';
  
  /* ============================================================
     1 · NAV — mobile burger + dropdown
     ============================================================ */
  function initNav() {
    var burger = document.querySelector('.nav-burger');
    var nav = document.querySelector('.topbar .nav');
    if (burger && nav) {
      burger.addEventListener('click', function () {
        nav.classList.toggle('nav--mobile');
      });
    }
    var dds = document.querySelectorAll('.nav-dd');
    dds.forEach(function (el) {
      var toggle = el.querySelector('.nav-dd__toggle');
      if (!toggle) return;
      toggle.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var open = el.getAttribute('data-open') === 'true';
        dds.forEach(function (o) { o.setAttribute('data-open', 'false'); });
        el.setAttribute('data-open', open ? 'false' : 'true');
      });
    });
    document.addEventListener('click', function () {
      dds.forEach(function (o) { o.setAttribute('data-open', 'false'); });
    });
  }

  /* ============================================================
     2 · SINGLE-SELECT CHIP GROUPS (studio demo)
     ============================================================ */
  function initSingleSelect() {
    document.querySelectorAll('[data-single]').forEach(function (group) {
      group.addEventListener('click', function (e) {
        var btn = e.target.closest('button');
        if (!btn || !group.contains(btn)) return;
        group.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      });
    });
  }

  /* ============================================================
     3 · ANIMATED MASK REVEAL LENS (creative before/after)
     ============================================================ */
  function initLens() {
    document.querySelectorAll('.lens').forEach(function (lens) {
      var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      var active = false, open = false;
      var t = (parseInt(lens.getAttribute('data-seed') || '0', 10) % 10) || 3;
      var last = performance.now();

      function set(x, y, r) {
        if (x != null) lens.style.setProperty('--lx', x + '%');
        if (y != null) lens.style.setProperty('--ly', y + '%');
        if (r != null) lens.style.setProperty('--lr', r + '%');
      }
      function point(e) {
        if (open) return;
        var p = e.touches ? e.touches[0] : e;
        var rct = lens.getBoundingClientRect();
        var x = ((p.clientX - rct.left) / rct.width) * 100;
        var y = ((p.clientY - rct.top) / rct.height) * 100;
        active = true; lens.classList.add('is-touched');
        set(Math.max(0, Math.min(100, x)), Math.max(0, Math.min(100, y)), 30);
      }
      lens.addEventListener('mousemove', point);
      lens.addEventListener('touchmove', function (e) { point(e); if (e.cancelable) e.preventDefault(); }, { passive: false });
      lens.addEventListener('touchstart', point, { passive: true });
      lens.addEventListener('mouseleave', function () { active = false; });

      function loop(now) {
        var dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (!active && !open && !reduce) {
          t += dt;
          set(50 + 27 * Math.sin(t * 0.55), 45 + 17 * Math.sin(t * 0.83 + 1.1), 30);
        }
        requestAnimationFrame(loop);
      }
      if (!reduce) requestAnimationFrame(loop); else set(50, 46, 30);

      var btn = lens.querySelector('.lens__toggle');
      if (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          open = !open; lens.classList.add('is-touched');
          if (open) set(50, 50, 150); else set(56, 46, 30);
          btn.textContent = open ? (EN ? 'Show lens' : 'Mostra lente') : (EN ? 'Reveal all' : 'Rivela tutto');
        });
      }
    });
  }

  /* ============================================================
     4 · SPLIT / DISSOLVE (hands-free loop)
     ============================================================ */
  function initSplit() {
    document.querySelectorAll('.ba-split').forEach(function (sp) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { sp.classList.add('is-after'); return; }
      var on = false;
      setInterval(function () { on = !on; sp.classList.toggle('is-after', on); }, 2600);
    });
  }

  /* ============================================================
     5 · REVEAL ON SCROLL
     ============================================================ */
  function initReveal() {
    if (!('IntersectionObserver' in window)) {
      document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('.reveal').forEach(function (el) { io.observe(el); });
  }

  /* ============================================================
     6-7 · CONSENT — gestito da /assets/consent.js (banner unico, Consent Mode v2)
     ============================================================ */
  window.openCookieSettings = function () { if (window.cc) window.cc.open(); };
  function initConsent() {}

  /* ============================================================
     8 · FORMSPREE — AJAX submit + validation + feedback
     ============================================================ */
  function ensureMsg(form) {
    var m = form.querySelector('.form-msg');
    if (!m) { m = document.createElement('div'); m.className = 'form-msg'; form.appendChild(m); }
    return m;
  }
  function showMsg(form, text, isErr) {
    var m = ensureMsg(form); m.textContent = text; m.className = 'form-msg show ' + (isErr ? 'err' : 'ok');
  }
  function initForms() {
    document.querySelectorAll('form[data-formspree]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!form.checkValidity()) { form.reportValidity(); return; }
        var btn = form.querySelector('[type="submit"]');
        var label = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.textContent = EN ? 'Sending…' : 'Invio in corso…'; }
        // Modulo contatti (22/12/2026): prima il Worker staged-mail (mail a Vito + conferma a chi scrive),
        // se non risponde entro 10 s o dà errore si ripiega su Formspree come prima.
        // ?t=1 nell'indirizzo = prova: oggetto "[staged test]" e niente generate_lead nel contatore.
        var fev0 = form.getAttribute('data-event') || 'form_submit';
        var isTest = /[?&]t=1(&|$)/.test(location.search);
        var viaFormspree = function () {
          return fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        };
        var send = viaFormspree;
        if (fev0 === 'contact_submit' && window.fetch && window.AbortController) {
          send = function () {
            var fd = new FormData(form), ctl = new AbortController();
            var timer = setTimeout(function () { ctl.abort(); }, 10000);
            return fetch(CONTACT_URL, {
              method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ nome: fd.get('nome'), email: fd.get('email'), ruolo: fd.get('ruolo'), messaggio: fd.get('messaggio'),
                origine: location.pathname, lang: EN ? 'en' : 'it', test: isTest, _gotcha: fd.get('_gotcha') || '' })
            }).then(function (r) { clearTimeout(timer); return (r.ok || r.status === 400 || r.status === 429) ? r : viaFormspree(); },
                    function () { clearTimeout(timer); return viaFormspree(); });
          };
        }
        send()
          .then(function (res) {
            if (res.ok) {
              if (window.clarity) { try { window.clarity('event', form.getAttribute('data-event') || 'form_submit'); } catch (e) {} }
              var fev = form.getAttribute('data-event') || 'form_submit';
              window.hsEvent(fev);
              if (fev === 'contact_submit' && !isTest) window.hsEvent('generate_lead', { form: 'contatti' });
              if (fev === 'newsletter_signup') window.hsEvent('sign_up', { method: 'newsletter' });
              var redirect = form.getAttribute('data-redirect');
              if (redirect) { window.location.href = redirect; return; }
              form.reset();
              showMsg(form, form.getAttribute('data-success') || (EN ? '✓ Sent — we’ll be in touch.' : '✓ Inviato — ti risponderemo presto.'), false);
              if (btn) { btn.disabled = false; btn.innerHTML = label; }
            } else {
              if (res.status === 429 || res.status === 400) {
                showMsg(form, res.status === 429
                  ? (EN ? 'Too many messages in a short time. Try again later or email hello@home-staged.ai' : 'Troppi invii in poco tempo. Riprova più tardi o scrivici a hello@home-staged.ai')
                  : (EN ? 'Check your name, email and message, then try again.' : 'Controlla nome, email e messaggio e riprova.'), true);
                if (btn) { btn.disabled = false; btn.innerHTML = label; }
                return;
              }
              res.json().then(function (data) {
                var t = (data && data.errors) ? data.errors.map(function (x) { return x.message; }).join(', ')
                  : (EN ? 'Something went wrong. Try again or email hello@home-staged.ai' : 'Si è verificato un errore. Riprova o scrivici a hello@home-staged.ai');
                showMsg(form, t, true);
              }).catch(function () {
                showMsg(form, EN ? 'Something went wrong. Try again.' : 'Si è verificato un errore. Riprova.', true);
              });
              if (btn) { btn.disabled = false; btn.innerHTML = label; }
            }
          })
          .catch(function () {
            showMsg(form, EN ? 'Network error. Check your connection and retry.' : 'Errore di rete. Controlla la connessione e riprova.', true);
            if (btn) { btn.disabled = false; btn.innerHTML = label; }
          });
      });
    });
  }

  function initYear() {
    document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });
  }

  /* ---------- BEFORE/AFTER SLIDER (tabbed) ---------- */
  function initBA() {
    document.querySelectorAll('.ba').forEach(function (ba) {
      var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      var dragging = false, hover = false, t = 2, last = performance.now();
      function setPos(p) { p = Math.max(4, Math.min(96, p)); ba.style.setProperty('--pos', p + '%'); }
      function fromEvent(e) { var p = e.touches ? e.touches[0] : e; var r = ba.getBoundingClientRect(); setPos(((p.clientX - r.left) / r.width) * 100); }
      ba.addEventListener('pointerdown', function (e) { dragging = true; try { ba.setPointerCapture(e.pointerId); } catch (x) {} fromEvent(e); });
      ba.addEventListener('pointermove', function (e) { if (dragging) fromEvent(e); });
      window.addEventListener('pointerup', function () { dragging = false; });
      ba.addEventListener('mouseenter', function () { hover = true; });
      ba.addEventListener('mouseleave', function () { hover = false; });
      function loop(now) {
        var dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (!dragging && !hover && !reduce) { t += dt; setPos(50 + 30 * Math.sin(t * 0.5)); }
        requestAnimationFrame(loop);
      }
      if (!reduce) requestAnimationFrame(loop); else setPos(50);
    });
    document.querySelectorAll('.ba-tabs').forEach(function (tabs) {
      var after = document.getElementById('hero-ba-after');
      tabs.addEventListener('click', function (e) {
        var b = e.target.closest('.ba-tab'); if (!b) return;
        tabs.querySelectorAll('.ba-tab').forEach(function (x) { x.classList.toggle('is-on', x === b); });
        var img = b.getAttribute('data-img'); if (after && img) after.src = img;
        var alt = b.getAttribute('data-alt'); if (after && alt) after.alt = alt;
      });
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    initNav(); initSingleSelect(); initLens(); initSplit(); initReveal();
    initConsent(); initForms(); initYear(); initBA();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
