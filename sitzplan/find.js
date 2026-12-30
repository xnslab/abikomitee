/* Find your Seat  (wird geöffnet, wenn die Adresse #find=… enthält) */
(() => {
'use strict';


const b64u = (u8) => {
  let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (s) => {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u;
};
async function pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }
async function encode(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream !== 'undefined') {
    try { const z = await pipe(raw, new CompressionStream('deflate-raw')); if (z.length < raw.length) return 'z' + b64u(z); } catch {}
  }
  return 'p' + b64u(raw);
}
async function decode(code) {
  const kind = code[0], u = unb64u(code.slice(1));
  const raw = kind === 'z' ? await pipe(u, new DecompressionStream('deflate-raw')) : u;
  return JSON.parse(new TextDecoder().decode(raw));
}
window.SeatCodec = { encode, decode };

// Gast-Ansicht 
if (!location.hash.startsWith('#find=')) return;
addEventListener('hashchange', () => location.reload());

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').toLowerCase().trim();
const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d && m && y ? `${d}.${m}.${y}` : iso; };

async function start() {
  document.title = 'Find your Seat';
  document.body.className = 'find-mode';
  let data;
  try { data = await decode(location.hash.slice(6)); if (!data || !Array.isArray(data.t)) throw 0; }
  catch {
    document.body.innerHTML = card('<h1>Find your Seat</h1><p class="find-sub">Dieser Link ist ungültig oder unvollständig. Bitte scanne den QR-Code erneut oder frage das Team vor Ort.</p>');
    return;
  }
  const entries = [];
  data.t.forEach(([table, names]) => names.forEach((name) => entries.push({ name, n: norm(name), table, mates: names.filter((x) => x !== name) })));
  const meta = [data.e, fmtDate(data.d)].filter(Boolean).join('  ·  ');
  document.body.innerHTML = card(`
    <div class="find-logo"></div>
    <h1>Find your Seat</h1>
    <p class="find-event">${esc(meta)}</p>
    <form id="fForm" autocomplete="off">
      <label for="fq">Dein Name</label>
      <input id="fq" placeholder="Vor- und Nachname" autocapitalize="words" autocorrect="off" spellcheck="false">
      <button class="find-btn">Platz finden</button>
    </form>
    <div id="fRes" aria-live="polite"></div>`);
  const input = document.getElementById('fq'), res = document.getElementById('fRes');

  function search(q) {
    const tokens = norm(q).split(/\s+/).filter(Boolean); if (!tokens.length) return [];
    const full = norm(q);
    return entries.filter((e) => tokens.every((t) => e.n.includes(t)))
      .sort((a, b) => (b.n === full) - (a.n === full) || a.name.localeCompare(b.name)).slice(0, 10);
  }
  function showCard(e) {
    const mates = data.m && e.mates.length ? `<div class="find-mates"><p>Mit dir am Tisch</p><div>${e.mates.map((m) => `<span>${esc(m)}</span>`).join('')}</div></div>` : '';
    res.innerHTML = `<div class="find-result"><div class="find-hello">Hallo ${esc(e.name)}!</div><div class="find-lbl">Dein Platz ist an</div><div class="find-table">${esc(e.table)}</div>${mates}<button type="button" class="find-link" id="fAgain">Anderen Namen suchen</button></div>`;
    document.getElementById('fAgain').onclick = () => { input.value = ''; res.innerHTML = ''; input.focus(); };
  }
  function run(final) {
    const q = input.value; if (norm(q).length < (final ? 2 : 3)) { res.innerHTML = ''; return; }
    const m = search(q);
    if (!m.length) { res.innerHTML = final ? '<p class="find-none">Kein Treffer. Bitte prüfe die Schreibweise oder frage das Team vor Ort.</p>' : ''; return; }
    if (m.length === 1 || norm(m[0].name) === norm(q)) { if (m.length === 1 || final) { showCard(m[0]); return; } }
    res.innerHTML = '<p class="find-sub">Mehrere Treffer – tippe auf deinen Namen:</p><div class="find-list">' + m.map((e, i) => `<button type="button" data-i="${i}">${esc(e.name)}</button>`).join('') + '</div>';
    res.querySelectorAll('button[data-i]').forEach((b) => { b.onclick = () => showCard(m[+b.dataset.i]); });
  }
  input.addEventListener('input', () => run(false));
  document.getElementById('fForm').addEventListener('submit', (e) => { e.preventDefault(); run(true); input.blur(); });
  input.focus();
}
const card = (inner) => `<main class="find-wrap"><div class="find-card">${inner}</div><p class="find-foot">Sitzplaner</p></main>`;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
