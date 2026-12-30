'use strict';
const eventFields = (e = {}) => [
  { n: 'titel', label: 'Name', value: e.titel, required: true },
  { n: 'start_date', label: 'Datum', type: 'date', value: e.start_date, required: true },
  { n: 'end_date', label: 'Bis (optional)', type: 'date', value: e.end_date },
  { n: 'ort', label: 'Ort', value: e.ort },
  { n: 'beschreibung', label: 'Infos für alle', type: 'textarea', value: e.beschreibung },
  { n: 'ticket_preis', label: 'Ticketpreis in €', type: 'number', step: '0.01', value: e.ticket_preis ?? 0 },
  { n: 'max_tickets', label: 'Max. Tickets pro Person', type: 'number', value: e.max_tickets ?? 0 },
  { n: 'bestellung_offen', label: 'Schüler können Tickets anfragen', type: 'checkbox', value: e.bestellung_offen },
  { n: 'anfrage_bis', label: 'Anfragen möglich bis (optional)', type: 'datetime-local', value: alsEingabe(e.anfrage_bis) },
  { type: 'section', label: 'Bereiche' },
  ...BEREICHE.map(([k, l]) => ({ n: 'm_' + k, label: l, type: 'checkbox', value: hat(e, k) })),
];

const eventData = (v) => {
  const out = { end_date: v.end_date || null, anfrage_bis: v.anfrage_bis ? new Date(v.anfrage_bis).toISOString() : null, aus: [] };
  Object.entries(v).forEach(([k, x]) => { if (k.startsWith('m_')) { if (!x) out.aus.push(k.slice(2)); } else if (k !== 'end_date' && k !== 'anfrage_bis') out[k] = x; });
  return out;
};

Views.home = async (el) => {
  const events = (await DB.list('events')).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const today = new Date().toLocaleDateString('sv');
  const next = events.filter((e) => (e.end_date || e.start_date) >= today), past = events.filter((e) => (e.end_date || e.start_date) < today).reverse();
  const open = isKom() ? (await DB.list('ticket_orders')).filter((o) => wartet(o) || zuZahlen(o)) : [];
  const gestern = new Date(Date.now() - 864e5).toLocaleDateString('sv');
  const einlass = (e) => isStaff() && hat(e, 'tickets') && (e.max_tickets > 0 || Number(e.ticket_preis) > 0) && (e.end_date || e.start_date) >= gestern;
  const card = (e) => {
    const mine = open.filter((o) => o.event_id === e.id), asked = mine.filter(wartet).length, wait = mine.filter(zuZahlen).length;
    const d = new Date(e.start_date + 'T12:00'), info = [e.end_date && e.end_date !== e.start_date ? zeitraum(e) : '', e.ort].filter(Boolean).join(' · ');
    return html`<li><a href="#/event/${e.id}"><time datetime="${e.start_date}"><b>${d.getDate()}</b>${d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', '')} ${String(d.getFullYear()).slice(2)}</time>
      <span class="what"><b>${e.titel}</b>${info ? html`<span class="muted">${info}</span>` : ''}</span>${asked || wait ? html`<span class="state">${asked ? html`<span class="pill warn">${asked} ${asked === 1 ? 'Anfrage' : 'Anfragen'}</span>` : ''}${wait ? html`<span class="pill">${wait} unbezahlt</span>` : ''}</span>` : ''}</a>${einlass(e) ? html`<a class="btn einlass" href="#/event/${e.id}/einlass/scan" aria-label="Einlass ${e.titel}">Einlass</a>` : ''}</li>`;
  };
  put(el, html`${appHinweis()}<section id="news"></section><section id="todo"></section><div class="head"><h1>Events</h1>${isKom() ? html`<div class="row"><button id="newnews">+ Ankündigung</button><button class="primary" id="new">+ Event</button></div>` : ''}</div>
    ${next.length ? html`<ul class="events">${next.map(card)}</ul>` : empty('Noch keine Events.')}
    ${past.length ? html`<h2>Vergangen</h2><ul class="events past">${past.map(card)}</ul>` : ''}`);
  await announcements($('#news', el));
  await todos($('#todo', el));
  on(el, '#new', async () => {
    const v = await dialog('Neues Event', eventFields()); if (!v) return;
    const e = await DB.insert('events', eventData(v));
    location.hash = `#/event/${e.id}`;
  });
};

function parseStudents(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const delim = [';', '\t', ','].find((d) => lines[0].includes(d)) || ';';
  const rows = lines.map((l) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, '')));
  const head = rows[0].map((c) => c.toLowerCase());
  let [v, n, k] = ['vorname', 'nachname', 'klasse'].map((h) => head.indexOf(h));
  if (v >= 0 || n >= 0) rows.shift(); else [v, n, k] = [0, 1, 2];
  return rows.map((r) => ({ vorname: r[v] || '', nachname: r[n] || '', klasse: r[k] || '' })).filter((s) => s.vorname || s.nachname);
}

Views.students = async (el) => {
  const list = (await DB.list('students')).sort(nachName);
  const admin = ME.rolle === 'admin';
  put(el, html`<div class="head"><h1>Schülerliste <span class="count">${list.length}</span></h1><div class="row">
      <button id="codes">Zugangscodes drucken</button><button id="imp">Importieren</button><button class="primary" id="add">+ Schüler</button></div></div>
    <input type="search" id="q" placeholder="Suchen">
    ${table(['Name', 'Klasse', 'Rolle', 'Zugangscode', ''], list.map((s) => [voll(s), s.klasse, ROLLEN.find((r) => r[0] === s.rolle)[1],
      s.user_id ? html`<span class="pill ok">aktiviert</span> ${s.benutzername || ''}` : html`<code>${codeFmt(s.code)}</code>`,
      admin || s.rolle === 'schueler' ? html`<button class="small" data-edit="${s.id}">Bearbeiten</button>` : '']))}`);
  const fields = (s = {}) => [{ n: 'vorname', label: 'Vorname', value: s.vorname, required: true }, { n: 'nachname', label: 'Nachname', value: s.nachname, required: true },
    { n: 'klasse', label: 'Klasse', value: s.klasse }, ...(admin ? [{ n: 'rolle', label: 'Rolle', type: 'select', value: s.rolle || 'schueler', options: ROLLEN }] : [])];
  on(el, '#q', (i) => { const q = i.value.toLowerCase(); $$('tbody tr', el).forEach((tr) => { tr.hidden = !tr.textContent.toLowerCase().includes(q); }); }, 'input');
  on(el, '#add', async () => { const v = await dialog('Schüler hinzufügen', fields()); if (v) { await DB.insert('students', v); refresh(); } });
  on(el, '#imp', async () => {
    const v = await dialog('Liste importieren', [{ n: 't', label: 'Vorname;Nachname;Klasse, eine Person pro Zeile', type: 'textarea', required: true }], 'Importieren');
    if (!v) return;
    const key = (s) => `${s.vorname}|${s.nachname}|${s.klasse}`.toLowerCase(), have = new Set(list.map(key));
    let n = 0;
    for (const s of parseStudents(v.t)) if (!have.has(key(s))) { have.add(key(s)); await DB.insert('students', s); n++; }
    toast(`${n} Schüler importiert`); refresh();
  });
  on(el, '[data-edit]', async (b) => {
    const s = list.find((x) => x.id === b.dataset.edit);
    const v = await dialog(voll(s), [...fields(s), { n: 'reset', label: 'Neuen Zugangscode erzeugen (Passwort vergessen)', type: 'checkbox' }, { n: 'del', label: 'Schüler löschen (inkl. Bestellungen & Tickets)', type: 'checkbox' }]);
    if (!v) return;
    const { reset, del, ...patch } = v;
    if (del) { if (s.id === ME.id) throw new Error('Dich selbst kannst du nicht löschen'); if (!(await confirmBox(`${voll(s)} wirklich löschen?`))) return; await DB.remove('students', s.id); }
    else {
      if (reset) Object.assign(patch, { user_id: null, code: Array.from(crypto.getRandomValues(new Uint32Array(8)), (x) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x % 31]).join('') });
      if (reset && s.id === ME.id) throw new Error('Den eigenen Code kann nur ein anderer Admin zurücksetzen');
      await DB.update('students', s.id, patch);
    }
    refresh();
  });
  on(el, '#codes', () => {
    const open = list.filter((s) => !s.user_id);
    if (!open.length) return toast('Alle sind schon aktiviert');
    const url = location.href.split('#')[0];
    printDoc(html`<div class="tiles">${open.map((s) => html`<div class="tile"><b>${voll(s)}</b><span>${s.klasse}</span><span class="big">${codeFmt(s.code)}</span><small>${url} → „Erstes Mal“</small></div>`)}</div>`);
  });
};

Views.settings = async (el) => {
  const s = SETTINGS, events = (await DB.list('events')).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const feld = (n, l, ph = '') => html`<label class="field"><span>${l}</span><input name="${n}" value="${s[n] || ''}" placeholder="${ph}"></label>`;
  put(el, html`<div class="head"><h1>Einstellungen</h1></div>
    <div class="settings">
      <form id="f" class="settings-col">
        <section class="card"><h3>Allgemein</h3>
          ${feld('app_name', 'Name der App')}
          <div class="field"><span>Logo</span><div class="logoprev">${s.logo ? html`<img src="${s.logo}" alt="">` : ''}<label class="btn">${s.logo ? 'Ändern' : 'Hochladen'}<input type="file" id="logofile" accept="image/*" hidden></label>${s.logo ? html`<button type="button" class="ghost" id="logoweg">Entfernen</button>` : ''}</div></div>
        </section>
        <section class="card"><h3>Bezahlung</h3>
          ${feld('empfaenger', 'Kontoinhaber')}${feld('iban', 'IBAN')}${feld('paypal', 'PayPal-Link (optional)')}
        </section>
        <section class="card"><h3>Schichten</h3>
          <label class="check"><input type="checkbox" name="austragen_erlaubt" ${s.austragen_erlaubt !== false ? 'checked' : ''}> Schüler dürfen sich selbst aus Schichten austragen</label>
          <label class="check"><input type="checkbox" name="tausch_erlaubt" ${s.tausch_erlaubt !== false ? 'checked' : ''}> Schüler dürfen Schichten zum Tausch anbieten und übernehmen</label>
        </section>
        <div class="savebar"><button class="primary">Speichern</button></div>
      </form>
      <section class="card settings-col"><h3>Bereiche pro Event</h3>
        ${events.length ? events.map((e) => html`<div class="evset"><div><b>${e.titel}</b><span class="muted">${datum(e.start_date)}</span></div>
          <div class="toggles">${BEREICHE.map(([k, l]) => html`<label class="toggle"><input type="checkbox" data-ev="${e.id}" data-k="${k}" ${hat(e, k) ? 'checked' : ''}><span>${l}</span></label>`)}</div></div>`) : empty('Noch keine Events.')}
      </section>
    </div>
    ${DB.demo ? html`<p><button id="reset">Demo-Daten zurücksetzen</button></p>` : ''}`);
  on(el, '#f', async (f) => { await DB.update('settings', 1, { ...Object.fromEntries(new FormData(f)), austragen_erlaubt: f.austragen_erlaubt.checked, tausch_erlaubt: f.tausch_erlaubt.checked }); toast('Gespeichert'); refresh(); }, 'submit');
  on(el, '[data-ev]', async (c) => {
    const e = events.find((x) => x.id === c.dataset.ev);
    e.aus = BEREICHE.map(([k]) => k).filter((k) => !el.querySelector(`[data-ev="${e.id}"][data-k="${k}"]`).checked);
    await DB.update('events', e.id, { aus: e.aus }); toast('Gespeichert');
  }, 'change');
  const logoSpeichern = async (url) => { await DB.update('settings', 1, { logo: url }); toast('Logo gespeichert'); refresh(); };
  on(el, '#logofile', async (inp) => {
    const file = inp.files[0]; if (!file) return;
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      await logoSpeichern(c.toDataURL('image/png'));
    } catch { toast('Das Bild konnte nicht gelesen werden'); }
  }, 'change');
  on(el, '#logoweg', () => logoSpeichern(''));
  on(el, '#reset', () => { DB.reset(); location.reload(); });
};

// Rosette auf Tickez
function rosette(id) {
  let h = 2166136261; for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const zipfel = 7 + (h % 7), tiefe = 0.2 + ((h >>> 4) % 5) * 0.05, dreh = ((h >>> 8) % 60) / 60; let d = '';
  for (let ring = 0; ring < 13; ring++) {
    const r = 34 + ring * 17;
    for (let i = 0; i <= 240; i++) {
      const w = (i / 240) * Math.PI * 2, q = r * (1 + tiefe * Math.sin(zipfel * w + dreh * 6 + ring * 0.32));
      d += `${i ? 'L' : 'M'}${(300 + q * Math.cos(w)).toFixed(1)} ${(118 + q * Math.sin(w)).toFixed(1)}`;
    }
  }
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 430 250"><path d="${d}" fill="none" stroke="#fff" stroke-width="1.1"/></svg>`)}")`;
}
function sammelkarte(e, tickets) {
  const n = tickets.length, qr = n > 1 ? 'ABIG:' + gruppeVon(tickets[0]) : 'ABI:' + tickets[0].token; // Rückseite: Gruppen-Code, bei nur einem Ticket dessen Code
  const d = new Date(e.start_date + 'T12:00');
  return html`<article class="holo" role="button" tabindex="0" aria-pressed="false" aria-label="${e.titel}: QR-Code zeigen"><div class="holo-flip"><div class="holo-card" style="${`--rosette:${rosette(e.id)}`}"><i class="h-lines"></i><i class="h-sheen"></i><i class="h-glare"></i>
    <div class="h-main"><div class="h-top">${SETTINGS.logo ? html`<img src="${SETTINGS.logo}" class="${ICON.mono ? 'mono' : ''}" alt="">` : ''}${SETTINGS.app_name || 'Abikomitee'}</div>
      <div class="h-title">${e.titel}</div>${e.ort ? html`<div class="h-ort">${e.ort}</div>` : ''}
      <div class="h-who">${voll(ME)}<span>${[ME.klasse, `${n} ${n === 1 ? 'Ticket' : 'Tickets'}`].filter(Boolean).join(' · ')}</span></div></div>
    <div class="h-stub"><b>${d.getDate()}</b><span>${d.toLocaleDateString('de-DE', { month: 'long' })}</span><span>${d.getFullYear()}</span></div></div>
    <div class="holo-back">${qrSvg(qr)}<div><b>${e.titel}</b><span>${voll(ME)}</span><span>${n} ${n > 1 ? 'Tickets' : 'Ticket'}</span></div></div></div></article>`;
}
// Spiegelung (bewegen am handy)
function spiegeln(el) {
  const karten = $$('.holo', el); if (!karten.length) return;
  // Antippen drehen
  const drehen = (k) => { const auf = k.classList.toggle('um'); k.classList.remove('live'); k.setAttribute('aria-pressed', auf); setze(k, 38, 34); k.dataset.ruhe = Date.now() + 650; };
  const ruhig = (k) => k.classList.contains('um') || Date.now() < (k.dataset.ruhe || 0);
  on(el, '.holo', drehen);
  on(el, '.holo', (k, ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); drehen(k); } }, 'keydown');
  const setze = (k, x, y) => { const s = $('.holo-flip', k).style; s.setProperty('--x', x + '%'); s.setProperty('--y', y + '%'); s.setProperty('--ry', (x - 50) / 4 + 'deg'); s.setProperty('--rx', (50 - y) / 5 + 'deg'); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let beruehrt = false, raf = 0;
  const start = performance.now(), auftakt = (t) => { // beim öffnen funkel
    const p = Math.min(1, (t - start) / 1500), w = 1 - (1 - p) ** 3; if (beruehrt) return;
    karten.forEach((k) => { if (ruhig(k)) return; k.classList.add('live'); setze(k, 100 - 62 * w, 80 - 46 * w); });
    if (p < 1) raf = requestAnimationFrame(auftakt); else karten.forEach((k) => k.classList.remove('live'));
  };
  raf = requestAnimationFrame(auftakt);
  karten.forEach((k) => {
    k.addEventListener('pointermove', (ev) => { if (ruhig(k)) return; beruehrt = true; const r = k.getBoundingClientRect(), z = (v) => Math.max(0, Math.min(100, v * 100)); k.classList.add('live'); setze(k, z((ev.clientX - r.left) / r.width), z((ev.clientY - r.top) / r.height)); });
    ['pointerleave', 'pointercancel'].forEach((n) => k.addEventListener(n, () => { if (ruhig(k)) return; k.classList.remove('live'); setze(k, 38, 34); }));
  });
  let null0 = null;
  const neigen = (ev) => {
    if (ev.beta == null || ev.gamma == null) return;
    beruehrt = true; null0 ||= [ev.gamma, ev.beta];
    null0 = [null0[0] + (ev.gamma - null0[0]) * 0.01, null0[1] + (ev.beta - null0[1]) * 0.01]; 
    const z = (v) => Math.max(0, Math.min(100, 50 + v * 2.2));
    karten.forEach((k) => { if (ruhig(k)) return; k.classList.add('live'); setze(k, z(ev.gamma - null0[0]), z(ev.beta - null0[1])); });
  };
  const D = window.DeviceOrientationEvent, an = () => window.addEventListener('deviceorientation', neigen);
  if (matchMedia('(pointer: coarse)').matches && D) {
    if (D.requestPermission) karten.forEach((k) => k.addEventListener('click', () => D.requestPermission().then((r) => { if (r === 'granted') an(); }).catch(() => {}), { once: true }));
    else an();
  }
  cleanup = () => { cancelAnimationFrame(raf); beruehrt = true; window.removeEventListener('deviceorientation', neigen); };
}

// Persönliche Übersicht Tickets, Bezahlung, Schichten, Aufgaben
Views.mine = async (el) => {
  const mine = { student_id: ME.id };
  const [events, orders, tickets, assigns, shifts, tasks] = await Promise.all([DB.list('events'), DB.list('ticket_orders', mine), DB.list('tickets', mine), DB.list('shift_assignments', mine), DB.list('shifts'), DB.list('tasks', mine)]);
  await ICON.fertig;
  const ev = (id) => events.find((e) => e.id === id), heute = new Date().toLocaleDateString('sv');
  const my = shifts.filter((s) => assigns.some((a) => a.shift_id === s.id)).sort((a, b) => (a.tag + a.von).localeCompare(b.tag + b.von));
  const von = (e) => tickets.filter((t) => t.event_id === e.id), vorbei = (e) => (e.end_date || e.start_date) < heute;
  const meine = events.filter((e) => hat(e, 'tickets') && von(e).length).sort((a, b) => vorbei(a) - vorbei(b) || a.start_date.localeCompare(b.start_date));
  const offen = orders.filter((o) => o.anzahl && hat(ev(o.event_id), 'tickets') && (wartet(o) || zuZahlen(o) || !o.genehmigt));
  put(el, html`${meine.length ? html`<div class="holos">${meine.map((e) => sammelkarte(e, von(e)))}</div>` : html`<div class="head"><h1>Hallo ${ME.vorname}</h1></div>`}
    ${offen.length ? html`<h2>Offene Tickets</h2><div class="grid">${offen.map((o) => html`<a class="card" href="#/event/${o.event_id}/tickets"><h3>${ev(o.event_id).titel}</h3>
      <span>${orderStatus(o)}</span>${zuZahlen(o) ? html`<b>${euro(zuZahlen(o) * ev(o.event_id).ticket_preis)}</b>` : ''}</a>`)}</div>` : ''}
    ${meine.filter((e) => !vorbei(e)).map((e) => html`<div class="head"><h2>${e.titel}</h2><button data-print="${e.id}">Alle als PDF</button></div>${ticketCards(von(e), e)}`)}
    ${my.length ? html`<h2>Schichten <span class="count">${std(my.reduce((a, s) => a + hours(s), 0))}</span></h2>
      ${table(['Schicht', 'Event', 'Tag', 'Zeit'], my.map((s) => [s.titel, ev(s.event_id).titel, datum(s.tag), `${uhr(s.von)}–${uhr(s.bis)}`]))}` : ''}
    ${tasks.length ? html`<h2>Aufgaben</h2>${tasks.map((t) => html`<label class="check line"><input type="checkbox" data-task="${t.id}" ${t.erledigt ? 'checked' : ''}> ${t.titel} <span class="muted">${ev(t.event_id).titel}${t.faellig ? ' · bis ' + datum(t.faellig) : ''}</span></label>`)}` : ''}
    ${meine.length || offen.length || my.length || tasks.length ? '' : empty('Noch keine Tickets, Schichten oder Aufgaben.')}`);
  spiegeln(el);
  on(el, '[data-print]', (b) => saveTickets($$('[data-qrkey]', b.closest('.head').nextElementSibling).map((c) => c.dataset.qrkey), 'pdf'));
  on(el, '[data-task]', (c) => DB.rpc('finish_task', { p_task: c.dataset.task, p_done: c.checked }), 'change');
};
