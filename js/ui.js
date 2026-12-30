'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
const html = (s, ...v) => new Safe(s.reduce((a, x, i) => a + x + (i < v.length ? part(v[i]) : ''), ''));
const put = (el, h) => { el.innerHTML = String(h); };

const euro = (n) => Number(n || 0).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const datum = (d) => (d ? d.slice(0, 10).split('-').reverse().join('.') : '');
const zeitraum = (e) => (e.end_date && e.end_date !== e.start_date ? `${datum(e.start_date).slice(0, 6)}–${datum(e.end_date)}` : datum(e.start_date));
const uhr = (t) => String(t || '').slice(0, 5);
const voll = (s) => (s ? `${s.vorname} ${s.nachname}` : '–');
const nachName = (a, b) => a.klasse.localeCompare(b.klasse, 'de') || a.nachname.localeCompare(b.nachname, 'de') || a.vorname.localeCompare(b.vorname, 'de');
const codeFmt = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;

function toast(msg, bad) {
  const d = document.createElement('div'); d.className = 'toast' + (bad ? ' bad' : ''); d.textContent = msg; d.setAttribute('role', 'status');
  ($('dialog[open]') || document.fullscreenElement || document.body).append(d); setTimeout(() => d.remove(), 3200); // im Fenster, sonst verdeckt
}
const on = (root, sel, fn, ev = 'click') => $$(sel, root).forEach((el) => el.addEventListener(ev, async (e) => {
  if (ev === 'submit') e.preventDefault();
  try { await fn(el, e); } catch (err) { toast(err.message || 'Das hat nicht geklappt', true); }
}));


function dialog(title, fields, okText = 'Speichern', note = '') {
  const field = (f) => {
    const v = f.value ?? '';
    if (f.type === 'section') return html`<h4 class="sec">${f.label}</h4>`;
    const wenn = f.wenn ? html`data-wenn="${f.wenn.join(' ')}"` : ''; // [Feld, Wert, Wert …]
    if (f.type === 'checkbox') return html`<label class="check" ${wenn}><input type="checkbox" name="${f.n}" ${v ? 'checked' : ''}> ${f.label}</label>`;
    const input = f.type === 'select' ? html`<select name="${f.n}">${f.options.map(([k, l]) => html`<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`)}</select>`
      : f.type === 'textarea' ? html`<textarea name="${f.n}" rows="5" ${f.required ? 'required' : ''} placeholder="${f.placeholder}">${v}</textarea>`
      : html`<input name="${f.n}" type="${f.type || 'text'}" value="${v}" ${f.required ? 'required' : ''} ${f.type === 'number' ? html`min="0" step="${f.step || 1}"` : ''} placeholder="${f.placeholder}">`;
    return html`<label class="field" ${wenn}><span>${f.label}</span>${input}</label>`;
  };
  return new Promise((res) => {
    const d = document.createElement('dialog');
    put(d, html`<form method="dialog"><h3>${title}</h3>${note ? html`<p class="muted">${note}</p>` : ''}${fields.map(field)}
      <div class="actions"><button value="no" formnovalidate>Abbrechen</button><button value="ok" class="primary">${okText}</button></div></form>`);
    document.body.append(d);
    const zeigen = () => $$('[data-wenn]', d).forEach((l) => {
      const [n, ...werte] = l.dataset.wenn.split(' '), q = $(`[name="${n}"]`, d);
      l.hidden = q.closest('[hidden]') || !werte.includes(q.type === 'checkbox' ? String(q.checked) : q.value);
      $$('input,textarea,select', l).forEach((x) => { x.disabled = l.hidden; });
    });
    zeigen(); d.addEventListener('change', zeigen);
    d.addEventListener('close', () => {
      let out = null;
      if (d.returnValue === 'ok') {
        out = {};
        fields.forEach((f) => { if (f.type === 'section') return; const el = $(`[name="${f.n}"]`, d); out[f.n] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? Number(el.value || 0) : el.value.trim(); });
      }
      d.remove(); res(out);
    });
    d.showModal();
  });
}
// Fensta
function fensterZeigen(titel, inhalt) {
  const d = document.createElement('dialog');
  put(d, html`<h3>${titel}</h3>${inhalt}<form method="dialog" class="actions"><button>Schließen</button></form>`);
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal();
  return d;
}
// Bereiche bei Events, die das Komitee aus machen kann
const anfrageOffen = (e) => !!e.bestellung_offen && (!e.anfrage_bis || new Date(e.anfrage_bis) > new Date());
const zeitpunkt = (iso) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
const alsEingabe = (iso) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const BEREICHE = [['tickets', 'Tickets'], ['umfragen', 'Umfragen'], ['schichten', 'Schichtplan'], ['kasse', 'Kasse'], ['sitzplan', 'Sitzplan'], ['aufgaben', 'Aufgaben'], ['finanzen', 'Finanzen']];
const hat = (e, k) => !(e?.aus || []).includes(k);
const confirmBox = async (text) => !!(await dialog('Bist du sicher?', [], 'Ja', text));

function printDoc(content) {
  let p = $('#printarea'); if (!p) { p = document.createElement('div'); p.id = 'printarea'; document.body.append(p); }
  put(p, content); setTimeout(() => window.print(), 60);
}
function qrModules(text) {
  const { QRCode, QRErrorCorrectLevel: E } = window.QRLib;
  let q; for (let v = 2; v <= 15 && !q; v++) { try { const x = new QRCode(v, E.M); x.addData(text); x.make(); q = x; } catch {} }
  return q;
}
function qrSvg(text) {
  const q = qrModules(text), n = q.getModuleCount(); let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return new Safe(`<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="QR-Code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`);
}

// GiroCode 
function giroCode(name, iban, betrag, zweck) {
  iban = (iban || '').replace(/\s/g, '').toUpperCase();
  if (!name || !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban) || !(betrag > 0)) return '';
  const text = ['BCD', '002', '1', 'SCT', '', name.slice(0, 70), iban, 'EUR' + betrag.toFixed(2), '', '', zweck.slice(0, 140)].join('\n');
  return qrSvg(unescape(encodeURIComponent(text))); // UTF-8-Bytes
}

// Ticket als Bild oder PDF speichern
const CARDS = new Map(); // QR-Inhalt/ Angaben auf der Karte
function ticketCanvas(t) {
  const W = 800, H = 1120, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), q = qrModules(t.qr), n = q.getModuleCount();
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#69327A'; g.fillRect(0, 0, W, 24);
  const text = (s, y, size, weight = 400, color = '#1c1a24') => { g.fillStyle = color; g.font = `${weight} ${size}px Figtree, system-ui, sans-serif`; g.textAlign = 'center'; g.fillText(s, W / 2, y, W - 80); };
  text(t.titel, 120, 56, 700); text(t.wann, 175, 32, 400, '#66637a');
  const cell = Math.floor(640 / n), size = cell * n, x = (W - size) / 2;
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect(x + k * cell, 230 + r * cell, cell, cell);
  text(t.wer, 950, 44, 700); text(t.art, 1010, 34, 600, '#A84D97'); text(t.code, 1070, 28, 400, '#6d6a7c');
  return c;
}
const bytes = (dataUrl) => Uint8Array.from(atob(dataUrl.split(',')[1]), (ch) => ch.charCodeAt(0));
// pdf 1
function pdfBlob(canvases) {
  const parts = [], offs = []; let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(b); len += b.length; };
  const obj = (id, dict, stream) => { offs[id] = len; push(`${id} 0 obj\n${dict}\n`); if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); } push('endobj\n'); };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${canvases.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${canvases.length} >>`);
  canvases.forEach((c, i) => {
    const p = 3 + i * 3, img = bytes(c.toDataURL('image/jpeg', 0.95)), draw = 'q 298 0 0 417.2 0 0 cm /I Do Q';
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 298 417.2] /Resources << /XObject << /I ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
    obj(p + 1, `<< /Length ${draw.length} >>`, draw);
    obj(p + 2, `<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>`, img);
  });
  const size = 3 + canvases.length * 3, xref = len;
  push(`xref\n0 ${size}\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
const dateiname = (...s) => s.join(' ').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-');
//  Handy download
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function saveTickets(qrs, art) {
  const list = qrs.map((k) => CARDS.get(k)), t = list[0];
  const name = dateiname(t.titel, t.wer, list.length > 1 ? 'alle Tickets' : t.code);
  if (art === 'png') saveFile(new Blob([bytes(ticketCanvas(t).toDataURL('image/png'))], { type: 'image/png' }), name + '.png');
  else saveFile(pdfBlob(list.map(ticketCanvas)), name + '.pdf');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-save]');
  if (b) saveTickets([b.closest('[data-qrkey]').dataset.qrkey], b.dataset.save);
});

const gruppeVon = (t) => t.order_id || t.sale_id;
// gruppen QR
function ticketCards(tickets, event) {
  const groups = new Map();
  tickets.forEach((t) => { const k = gruppeVon(t) || t.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
  const card = (qr, wer, art, code, cls = '') => {
    const wann = zeitraum(event) + (event.ort ? ' · ' + event.ort : '');
    CARDS.set(qr, { qr, titel: event.titel, wann, wer, art, code });
    return html`<div class="ticket ${cls}" data-qrkey="${qr}">${qrSvg(qr)}<b>${event.titel}</b><span>${wann}</span><span>${wer}</span><strong>${art}</strong><small>${code}</small>
      <div class="save"><button type="button" class="small" data-save="png">Als Bild</button><button type="button" class="small" data-save="pdf">Als PDF</button></div></div>`;
  };
  const kurz = (s) => s.slice(0, 8).toUpperCase();
  return html`<div class="tickets">${[...groups].map(([k, list]) => {
    list.sort((a, b) => (a.created_at + a.id).localeCompare(b.created_at + b.id));
    const who = `${list[0].inhaber} ${list[0].klasse}`;
    return [list.length > 1 ? card('ABIG:' + k, who, `Gruppenticket · ${list.length} Personen`, kurz(k), 'group') : '',
      list.map((t, i) => card('ABI:' + t.token, who, list.length > 1 ? `Einzelticket ${i + 1} von ${list.length}` : 'Einzelticket', kurz(t.token)))];
  })}</div>`;
}
const table = (head, rows) => html`<div class="scroll"><table><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c, i) => html`<td data-label="${head[i]}">${c}</td>`)}</tr>`)}</tbody></table></div>`;
const empty = (t) => html`<p class="empty">${t}</p>`;
