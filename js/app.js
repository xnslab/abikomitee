'use strict';
let ME = null, SETTINGS = {};
const isKom = () => ['komitee', 'admin'].includes(ME?.rolle);
const isStaff = () => isKom() || ME?.rolle === 'helfer';
const ROLLEN = [['schueler', 'Schüler'], ['helfer', 'Helfer (Verkauf & Einlass)'], ['komitee', 'Komitee'], ['admin', 'Admin']];
const FOOT = () => html`<footer class="foot"><a href="impressum.html">Impressum</a><a href="datenschutz.html">Datenschutz</a><a href="disclaimer.html">Disclaimer</a><a href="https://github.com/xnslab/abikomitee/wiki/" target="_blank" rel="noopener">Hilfe</a>${alsApp() ? '' : html`<a href="#" class="nur-browser" data-app>Als App</a>`}</footer>`;
const brandMark = (s) => s?.logo ? html`<img class="logo" src="${s.logo}" alt="">` : '';
const kopf = (rel, href) => { $$(`link[rel=${rel}]`).forEach((l) => l.remove()); const l = document.createElement('link'); l.rel = rel; l.href = href; document.head.append(l); };

// web-App
function webApp(name, logo) {
  const bild = (g) => {
    const c = document.createElement('canvas'); c.width = c.height = g; const x = c.getContext('2d'); x.fillStyle = logo ? '#fff' : '#69327A'; x.fillRect(0, 0, g, g);
    if (logo) { const [q, sx, sy, w, h] = logo, k = (g * 0.7) / Math.max(w, h); x.imageSmoothingQuality = 'high'; x.drawImage(q, sx, sy, w, h, (g - w * k) / 2, (g - h * k) / 2, w * k, h * k); }
    else { x.fillStyle = '#fff'; x.font = `700 ${g * 0.55}px Figtree, system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name[0].toUpperCase(), g / 2, g * 0.53); }
    return c.toDataURL('image/png');
  };
  const start = location.origin + location.pathname;
  kopf('apple-touch-icon', bild(180));
  kopf('manifest', 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify({ id: start, name, short_name: name, start_url: start, scope: new URL('.', start).href, display: 'standalone', background_color: '#faf9fb', theme_color: '#69327A',
    icons: [192, 512].map((g) => ({ src: bild(g), sizes: `${g}x${g}`, type: 'image/png' })) })));
  let m = $('meta[name=apple-mobile-web-app-title]'); if (!m) { m = document.createElement('meta'); m.name = 'apple-mobile-web-app-title'; document.head.append(m); } m.content = name;
}
const alsApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installieren = null; // Chrome instalatuon
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installieren = e; });
window.addEventListener('appinstalled', () => { installieren = null; $$('.nur-browser').forEach((x) => x.remove()); });
const TEILEN = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg>';
async function appAnleitung() {
  if (installieren) { const p = installieren; installieren = null; await p.prompt(); return; }
  const ua = navigator.userAgent, pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), t = html`<b>Teilen</b> ${new Safe(TEILEN)}`;
  const schritte = /iPhone|iPod/.test(ua) ? [html`Adresszeile gedrückt halten oder <b>•••</b> antippen, dann ${t}`, html`<b>Zum Home-Bildschirm</b>`, html`<b>Hinzufügen</b>`]
    : pad ? [html`Oben neben der Adresszeile auf ${t}`, html`<b>Zum Home-Bildschirm</b>`, html`<b>Hinzufügen</b>`]
      : /Android/.test(ua) ? [html`Oben rechts auf <b>⋮</b>`, html`<b>Zum Startbildschirm hinzufügen</b> oder <b>App installieren</b>`, html`<b>Installieren</b>`]
        : /Macintosh/.test(ua) && !/Chrome|Firefox/.test(ua) ? [html`Oben rechts auf ${t}`, html`<b>Zum Dock hinzufügen</b>`, html`<b>Hinzufügen</b>`]
          : [html`Diese Seite in Chrome oder Edge öffnen`, html`Rechts in der Adresszeile auf das Installieren-Symbol`, html`<b>Installieren</b>`];
  fensterZeigen('Als App hinzufügen', html`<ol class="schritte">${schritte.map((s) => html`<li><span>${s}</span></li>`)}</ol>`);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-app]')) { e.preventDefault(); appAnleitung(); }
  if (e.target.closest('[data-appweg]')) { try { localStorage.setItem('abi-app-hinweis', 'weg'); } catch {} $('.apphinweis')?.remove(); }
});
// Hinweis webApp
const appHinweis = () => {
  let weg = null; try { weg = localStorage.getItem('abi-app-hinweis'); } catch {}
  return alsApp() || weg || !matchMedia('(pointer: coarse)').matches ? '' : html`<div class="apphinweis nur-browser"><span>${SETTINGS.app_name || 'Abikomitee'} als App</span><button class="small" data-app>Hinzufügen</button><button class="small ghost" data-appweg aria-label="Ausblenden">×</button></div>`;
};
// Logo als Favicon
const ICON = { von: null, url: '', mono: false, fertig: Promise.resolve() };
function favicon(logo = '', name = 'Abikomitee') {
  if (ICON.von === logo && ICON.name === name) return; ICON.von = logo; ICON.name = name;
  const setze = (url) => {
    ICON.url = url; $$('link[rel=icon]').forEach((l) => l.remove());
    try { if (url) localStorage.setItem('abi-icon', url); else localStorage.removeItem('abi-icon'); } catch {}
    if (url) kopf('icon', url);
  };
  if (!logo) { ICON.mono = false; webApp(name); return setze(''); }
  ICON.fertig = (async () => {
    const img = new Image(); img.src = logo; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h;
    let g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data; let x1 = w, y1 = h, x2 = -1, y2 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 16) { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }
    if (x2 < 0) return;
    let leer = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 16) leer++;
    ICON.mono = leer > w * h * 0.05; // freigestelltes Logo: auf der Sammelkarte hell einfärben
    const bw = x2 - x1 + 1, bh = y2 - y1 + 1, k = 128 / Math.max(bw, bh), o = document.createElement('canvas'); o.width = o.height = 128;
    g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, x1, y1, bw, bh, (128 - bw * k) / 2, (128 - bh * k) / 2, bw * k, bh * k);
    if (ICON.von === logo) { setze(o.toDataURL('image/png')); webApp(name, [c, x1, y1, bw, bh]); }
  })().catch(() => {});
}
function navHint(nav = $('.top nav'), w = $('.navwrap')) {
  if (!nav || !w) return;
  const upd = () => { w.classList.toggle('more', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4); w.classList.toggle('less', nav.scrollLeft > 4); };
  nav.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd);
  const on_ = nav.querySelector('.on'); if (on_) nav.scrollLeft = Math.max(0, on_.offsetLeft - 48);
  upd();
}
const SUN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
const themeIcon = () => new Safe(isDark() ? SUN : MOON);
const isDark = () => document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
const Views = {}; 
let cleanup = null;

function shell(active) {
  const nav = [['#/', 'Events'], ['#/umfragen', 'Umfragen'], isKom() && ['#/helfer', 'Helferstunden'], isKom() && ['#/schueler', 'Schüler'], ME?.rolle !== 'admin' && ['#/meins', 'Meins'], isKom() && ['#/einstellungen', 'Einstellungen']].filter(Boolean);
  put($('#app'), html`<header class="top"><a class="brand" href="#/">${brandMark(SETTINGS)}${SETTINGS.app_name || 'Abikomitee'}</a>
    <div class="navwrap"><nav>${nav.map(([h, l]) => html`<a href="${h}" class="${h === active ? 'on' : ''}">${l}</a>`)}</nav></div>
    <div class="acts"><button id="theme" class="ghost theme" title="Hell/Dunkel" aria-label="Hell/Dunkel wechseln">${themeIcon()}</button><button id="logout" class="ghost">Abmelden</button></div></header>
    ${DB.demo ? html`<div class="demo">Demo</div>` : ''}<main id="view"></main>${FOOT()}`);
  document.title = SETTINGS.app_name || 'Abikomitee'; favicon(SETTINGS.logo || '', SETTINGS.app_name || 'Abikomitee'); navHint();
  on(document, '#theme', () => {
    const t = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('abi-theme', t); } catch {}
    $('#theme').innerHTML = String(themeIcon());
  });
  on(document, '#logout', async () => { await DB.logout(); ME = null; location.hash = '#/'; route(); });
  return $('#view');
}

async function loginView() {
  let br = {}; try { br = (await DB.rpc('public_branding')) || {}; } catch {}
  document.title = br.app_name || 'Abikomitee'; if (br.app_name) favicon(br.logo || '', br.app_name);
  put($('#app'), html`<main class="login"><div class="card"><a class="brand">${brandMark(br)}${br.app_name || 'Abikomitee'}</a>
    <div class="seg"><button class="on" data-m="login">Anmelden</button><button data-m="activate">Erstes Mal</button></div>
    <form id="lf"><label class="field"><span id="ul">Benutzername</span><input name="code" required autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="vorname.nachname"></label>
    <label class="field" ${DB.demo ? 'hidden' : ''}><span id="pwl">Passwort</span><input name="pw" type="password" minlength="6" ${DB.demo ? '' : 'required'} autocomplete="current-password"></label>
    <label class="check"><input type="checkbox" name="stay" checked> Eingeloggt bleiben</label>
    <button class="primary wide">Weiter</button></form>
    <a class="helplink" id="hl" href="https://github.com/xnslab/abikomitee/wiki/Anmelden#passwort-vergessen" target="_blank" rel="noopener">Passwort vergessen?</a>
    ${DB.demo ? html`<div class="row">${[['DEMOADMN', 'Admin'], ['DEMOSCHU', 'Schüler'], ['DEMOHELF', 'Helfer']].map(([c, l]) => html`<button data-demo="${c}">${l}</button>`)}</div>` : ''}</div></main>${FOOT()}`);
  let mode = 'login';
  const enter = async (code, pw, stay) => {
    const name = await DB[mode](code, pw, stay);
    location.hash = '#/'; await route();
    if (name) await dialog('Dein Benutzername', [], 'Verstanden', `Ab jetzt meldest du dich mit „${name}“ und deinem Passwort an. Den Zugangscode brauchst du nicht mehr.`);
  };
  on(document, '[data-m]', (b) => { mode = b.dataset.m; $$('[data-m]').forEach((x) => x.classList.toggle('on', x === b)); $('#ul').textContent = mode === 'login' ? 'Benutzername' : 'Zugangscode';
    $('[name=code]').placeholder = mode === 'login' ? 'vorname.nachname' : 'XXXX-XXXX';
    $('#pwl').textContent = mode === 'login' ? 'Passwort' : 'Neues Passwort festlegen (min. 6 Zeichen)';
    const hl = $('#hl'); hl.textContent = mode === 'login' ? 'Passwort vergessen?' : 'Hilfe zur ersten Anmeldung'; hl.href = 'https://github.com/xnslab/abikomitee/wiki/Anmelden#' + (mode === 'login' ? 'passwort-vergessen' : 'erste-anmeldung'); });
  on(document, '#lf', (f) => enter(f.code.value, f.pw.value, f.stay.checked), 'submit');
  on(document, '[data-demo]', (b) => { mode = 'login'; return enter(b.dataset.demo, ''); });
}

let seq = 0;
async function route() {
  const my = ++seq;
  cleanup?.(); cleanup = null;
  try {
    const geteilt = location.hash.match(/^#\/?(?:u|umfrage)\/([^/?]+)/);
    if (geteilt) return await Views.umfrage(geteilt[1]);
    ME = await DB.me();
    if (!ME) return loginView();
    SETTINGS = (await DB.list('settings'))[0] || {};
    if (my !== seq) return;
    const [page = '', id, tab, sub] = location.hash.replace(/^#\/?/, '').split('/');
    const view = shell(page === 'event' || !page ? '#/' : '#/' + page);
    if (page === 'event') await Views.event(view, id, tab, sub);
    else if (page === 'schueler' && isKom()) await Views.students(view);
    else if (page === 'einstellungen' && isKom()) await Views.settings(view);
    else if (page === 'helfer' && isKom()) await Views.hours(view);
    else if (page === 'umfragen') await Views.polls(view, id);
    else if (page === 'meins') await Views.mine(view);
    else await Views.home(view);
  } catch (e) {
    console.error(e);
    put($('#app'), html`<main class="login"><div class="card"><h2>Fehler</h2><p>${e.message}</p><button onclick="location.hash='#/';location.reload()">Neu laden</button></div></main>`);
  }
}

async function refresh() { const y = scrollY; await route(); scrollTo(0, y); }
window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', route);
