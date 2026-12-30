'use strict';
const Tabs = {}; 
Views.event = async (el, id, tab) => {
  const e = (await DB.list('events', { id }))[0];
  if (!e) { put(el, empty('Event nicht gefunden.')); return; }
  const tabs = [['einlass', 'Einlass', isStaff()], ['info', 'Übersicht', true], ['tickets', 'Tickets', true], ['umfragen', 'Umfragen', true], ['schichten', 'Schichtplan', true],
    ['kasse', 'Kasse', isStaff()], ['sitzplan', 'Sitzplan', isKom()], ['aufgaben', 'Aufgaben', isKom()], ['finanzen', 'Finanzen', isKom()]]
    .filter((t) => t[2] && (t[0] === 'einlass' ? hat(e, 'tickets') || hat(e, 'kasse') : t[0] === 'info' || hat(e, t[0])));
  const cur = tabs.some((t) => t[0] === tab) ? tab : 'info';
  put(el, html`<a class="back" href="#/">← Alle Events</a><div class="head"><div><h1>${e.titel}</h1><span class="muted">${zeitraum(e)}${e.ort ? ' · ' + e.ort : ''}</span></div></div>
    <div class="navwrap tabwrap"><nav class="tabs">${tabs.map(([k, l]) => html`<a href="#/event/${e.id}/${k}" class="${k === cur ? 'on' : ''}">${l}</a>`)}</nav></div><section id="tab"></section>`);
  navHint($('.tabs', el), $('.tabwrap', el));
  await Tabs[cur]($('#tab', el), e);
};

Tabs.info = async (el, e) => {
  put(el, html`<div class="card"><p class="pre">${e.beschreibung || 'Noch keine Infos.'}</p></div>
    ${isKom() ? html`<div class="row"><button id="edit">Event bearbeiten</button><button id="del" class="ghost">Event löschen</button></div>` : ''}`);
  on(el, '#edit', async () => { const v = await dialog('Event bearbeiten', eventFields(e)); if (v) { await DB.update('events', e.id, eventData(v)); refresh(); } });
  on(el, '#del', async () => { if (await confirmBox(`„${e.titel}“ mit allen Tickets, Verkäufen und Plänen löschen?`)) { await DB.remove('events', e.id); location.hash = '#/'; } });
};

const istGast = (s) => !s.product_id && s.produkt === 'Gästeticket';
// angefragt -> genehmigt -> bezahlt -> QR-Codes
const wartet = (o) => !!o && !o.geprueft && o.anzahl > 0;
const zuZahlen = (o) => (o ? Math.max(0, o.genehmigt - o.freigeschaltet) : 0);
function orderStatus(o) {
  if (wartet(o)) return html`<span class="pill warn">Anfrage über ${o.anzahl} wird geprüft</span>`;
  if (!o || !o.anzahl) return '';
  if (!o.genehmigt) return html`<span class="pill warn">Anfrage abgelehnt</span>`;
  const weniger = o.genehmigt < o.anzahl ? html`<span class="pill">${o.genehmigt} von ${o.anzahl} genehmigt</span> ` : '';
  return html`${weniger}${zuZahlen(o) ? html`<span class="pill warn">${zuZahlen(o)} zu bezahlen</span>` : html`<span class="pill ok">Bezahlt & freigeschaltet</span>`}`;
}

// großr zahl 676767
let frischAngefragt = false;
const CHECK = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
function meinStatus(o) {
  if (!o || !o.anzahl) return '';
  const tickets = (n) => `${n} ${n === 1 ? 'Ticket' : 'Tickets'}`;
  if (wartet(o)) return html`<div class="tstatus wait ${frischAngefragt ? 'pop' : ''}"><div class="ring">${new Safe(CHECK)}</div><div><b>Anfrage gesendet</b><span>Deine Anfrage über ${tickets(o.anzahl)} wird überprüft.</span></div></div>`;
  if (!o.genehmigt) return html`<div class="tstatus no"><div class="ring">${new Safe(CROSS)}</div><div><b>Anfrage abgelehnt</b><span>Wende dich bei Fragen ans Komitee.</span></div></div>`;
  const z = zuZahlen(o);
  return html`<div class="tstatus ok"><div class="big">${o.genehmigt}</div><div><b>freigegeben</b>${o.genehmigt < o.anzahl ? html`<span>von ${tickets(o.anzahl)} angefragt</span>` : ''}
    <span class="pill ${z ? 'warn' : 'ok'}">${z ? `${z} noch zu bezahlen` : 'Bezahlt'}</span>${z ? html`<small class="hinweis">Sobald das Geld bei uns eingegangen ist, schalten wir deine Tickets frei. Das kann mehrere Tage dauern.</small>` : ''}</div></div>`;
}

Tabs.tickets = async (el, e) => {
  const mineF = { event_id: e.id, student_id: ME.id };
  const own = (await DB.list('ticket_orders', mineF))[0];
  const ownTickets = await DB.list('tickets', mineF);
  const rest = zuZahlen(own);
  const ref = `${e.titel} ${ME.nachname} ${ME.vorname}`.slice(0, 140);
  let admin = '', names = [], orders = [], all = [], gaeste = [];
  if (isKom()) {
    let sales;
    [names, orders, all, sales] = await Promise.all([DB.list('students'), DB.list('ticket_orders', { event_id: e.id }), DB.list('tickets', { event_id: e.id }), DB.list('sales', { event_id: e.id })]);
    gaeste = sales.filter(istGast).sort((a, b) => a.vorname.localeCompare(b.vorname, 'de'));
    all = all.filter((t) => !t.sale_id || sales.find((s) => s.id === t.sale_id)?.bezahlt); // Codes nur für Bezahltes
    names = names.filter((s) => s.rolle !== 'admin'); names.sort(nachName);
    const sum = (f) => orders.reduce((a, o) => a + f(o), 0), gast = (f) => gaeste.reduce((a, s) => a + f(s), 0), pending = orders.filter(wartet).length;
    admin = html`<h2>Verwaltung</h2><div class="stats"><div><b>${sum((o) => o.anzahl)}</b>angefragt</div><div><b>${sum((o) => o.genehmigt) + gast((s) => s.menge)}</b>genehmigt</div><div><b>${sum((o) => o.freigeschaltet) + gast((s) => (s.bezahlt ? s.menge : 0))}</b>bezahlt</div><div><b>${all.filter((t) => t.eingecheckt_am).length}/${all.length}</b>eingecheckt</div><div><b>${euro(sum(zuZahlen) * e.ticket_preis + gast((s) => (s.bezahlt ? 0 : Number(s.summe))))}</b>offen</div></div>
      <div class="row"><input type="search" id="q" placeholder="Suchen"><label class="check"><input type="checkbox" id="onlyOpen"> nur offene</label></div>
      <div class="row"><button id="gast">+ Gast</button><button id="anfrageEinst">${anfrageOffen(e) ? (e.anfrage_bis ? `Anfragen offen bis ${zeitpunkt(e.anfrage_bis)}` : 'Anfragen offen') : 'Anfragen geschlossen'}</button>${pending ? html`<button class="primary" id="approveAll">Alle genehmigen</button>` : ''}<button id="bulk">Tickets für alle</button><button id="qrAll">QR-Codes drucken</button><button id="listPdf">Liste drucken</button></div>
      ${table(['Name', 'Klasse', 'Angefragt', 'Genehmigt', 'Bezahlt', 'Betrag offen', ''], names.map((s) => {
        const o = orders.find((x) => x.student_id === s.id), g = o?.genehmigt || 0, f = o?.freigeschaltet || 0, w = wartet(o);
        return [voll(s), s.klasse, w ? html`<span class="pill warn">${o.anzahl} neu</span>` : o?.anzahl || 0,
          html`<input class="num" type="number" min="${f}" value="${w ? o.anzahl : g}" data-n="${s.id}" aria-label="Genehmigte Tickets für ${voll(s)}">`,
          html`${g ? html`<input class="num" type="number" min="0" max="${g}" value="${f}" data-bez="${o.id}" aria-label="Bezahlte Tickets für ${voll(s)}"> ` : ''}<span class="pill ${g && f >= g ? 'ok' : g > f ? 'warn' : ''}">${f}/${g}</span>`, zuZahlen(o) ? euro(zuZahlen(o) * e.ticket_preis) : '–',
          html`${w ? html`<button class="small primary" data-ok="${o.id}">Genehmigen</button>` : ''}${zuZahlen(o) ? html`<button class="small primary" data-pay="${o.id}">Bezahlt ✓</button>` : ''}${f ? html`<button class="small" data-qr="${o.id}">QR</button><button class="small ghost" data-undo="${o.id}">Zurücknehmen</button>` : ''}<button class="small" data-add="${s.id}" title="Weitere Tickets buchen">+ Ticket</button>`];
      }))}
      ${gaeste.length ? html`<h2>Gäste</h2>${table(['Name', 'Klasse / Info', 'Tickets', 'Betrag', 'Bezahlt', ''], gaeste.map((s) => [s.vorname, s.klasse, s.menge, Number(s.summe) ? euro(s.summe) : 'frei',
        html`<input type="checkbox" data-gbez="${s.id}" ${s.bezahlt ? 'checked' : ''} aria-label="Bezahlt: ${s.vorname}">${s.bezahlt ? '' : html` <span class="pill warn">offen</span>`}`,
        html`${s.bezahlt ? html`<button class="small" data-gqr="${s.id}">QR</button>` : ''}<button class="small ghost" data-gdel="${s.id}">Löschen</button>`]))}` : ''}`;
  }
  put(el, html`${ME.rolle === 'admin' ? '' : html`<div class="card"><h3>Meine Tickets</h3><p class="muted">${euro(e.ticket_preis)} pro Ticket</p>
    ${anfrageOffen(e) ? html`${e.anfrage_bis ? html`<p class="frist">Anfragen möglich bis <b>${zeitpunkt(e.anfrage_bis)}</b></p>` : ''}<form id="order" class="row"><input class="num" type="number" name="n" min="${own?.freigeschaltet || 0}" max="${e.max_tickets}" value="${own?.anzahl || 0}" aria-label="Anzahl"><button class="primary">${own?.anzahl ? 'Ändern' : 'Anfragen'}</button></form>` : html`<p class="frist zu">${e.bestellung_offen && e.anfrage_bis ? `Anfragen waren bis ${zeitpunkt(e.anfrage_bis)} möglich.` : 'Ticket-Anfragen sind geschlossen.'}</p>`}
    ${meinStatus(own)}
    ${ownTickets.length ? html`<a class="btn primary zumeins" href="#/meins">${ownTickets.length === 1 ? 'Mein Ticket' : `Meine ${ownTickets.length} Tickets`} anzeigen</a>` : ''}
    ${rest > 0 ? html`<div class="pay"><p>${e.ticket_preis > 0 ? html`Bitte überweise <b>${euro(rest * e.ticket_preis)}</b> für ${rest} ${rest === 1 ? 'Ticket' : 'Tickets'}:` : 'Das Komitee schaltet deine Tickets noch frei.'}</p>
      ${e.ticket_preis > 0 ? html`<dl><dt>Empfänger</dt><dd>${SETTINGS.empfaenger}</dd><dt>IBAN</dt><dd>${SETTINGS.iban}</dd><dt>Verwendungszweck</dt><dd>${ref}</dd></dl>
        ${giroCode(SETTINGS.empfaenger, SETTINGS.iban, rest * e.ticket_preis, ref) ? html`<div class="giro">${giroCode(SETTINGS.empfaenger, SETTINGS.iban, rest * e.ticket_preis, ref)}<small>Mit der Banking-App scannen und überweisen</small></div>` : ''}` : ''}
      ${e.ticket_preis > 0 && /^https:\/\//.test(SETTINGS.paypal) ? html`<a class="btn" href="${SETTINGS.paypal}" target="_blank" rel="noopener">Mit PayPal zahlen</a>` : ''}</div>` : ''}</div>`}
    ${admin}`);
  // EINZELNE TICKETS zb Lehrer
  on(el, '#gast', async () => {
    const v = await dialog('Gast hinzufügen', [{ n: 'name', label: 'Name', required: true }, { n: 'klasse', label: 'Klasse / Info (optional)' }, { n: 'menge', label: 'Anzahl Tickets', type: 'number', value: 1 },
      { n: 'preis', label: 'Preis pro Ticket in €', type: 'number', step: '0.01', value: e.ticket_preis }, { n: 'bezahlt', label: 'Schon bezahlt', type: 'checkbox' }], 'Hinzufügen');
    if (!v) return;
    await DB.rpc('create_guest_tickets', { p_event: e.id, p_name: v.name, p_klasse: v.klasse, p_menge: Math.floor(v.menge), p_preis: v.preis, p_bezahlt: v.bezahlt });
    toast(`${v.name} hinzugefügt`); refresh();
  });
  on(el, '[data-gbez]', async (c) => { await DB.update('sales', c.dataset.gbez, { bezahlt: c.checked }); refresh(); }, 'change');
  on(el, '[data-gdel]', async (b) => { const s = gaeste.find((x) => x.id === b.dataset.gdel); if (await confirmBox(`${s.vorname} mit ${s.menge} ${s.menge === 1 ? 'Ticket' : 'Tickets'} löschen? Die QR-Codes werden ungültig.`)) { await DB.remove('sales', s.id); refresh(); } });
  on(el, '[data-gqr]', (b) => {
    const s = gaeste.find((x) => x.id === b.dataset.gqr), d = fensterZeigen(s.vorname, ticketCards(all.filter((t) => t.sale_id === s.id), e));
    if (s.menge > 1) { const p = document.createElement('button'); p.type = 'button'; p.textContent = 'Alle als PDF'; p.onclick = () => saveTickets($$('[data-qrkey]', d).map((c) => c.dataset.qrkey), 'pdf'); $('.actions', d).prepend(p); }
  });
  on(el, '#anfrageEinst', async () => {
    const v = await dialog('Ticket-Anfragen', [{ n: 'bestellung_offen', label: 'Schüler können Tickets anfragen', type: 'checkbox', value: e.bestellung_offen },
      { n: 'anfrage_bis', label: 'Möglich bis (leer = ohne Frist)', type: 'datetime-local', value: alsEingabe(e.anfrage_bis) }]);
    if (!v) return;
    await DB.update('events', e.id, { bestellung_offen: v.bestellung_offen, anfrage_bis: v.anfrage_bis ? new Date(v.anfrage_bis).toISOString() : null });
    toast('Gespeichert'); refresh();
  });
  on(el, '#order', async (f) => { await DB.rpc('order_tickets', { p_event: e.id, p_anzahl: Number(f.n.value) }); frischAngefragt = true; try { await refresh(); } finally { frischAngefragt = false; } }, 'submit');
  const filter = () => { const q = $('#q', el).value.toLowerCase(), o = $('#onlyOpen', el).checked; $$('tbody tr', el).forEach((tr) => { tr.hidden = !tr.textContent.toLowerCase().includes(q) || (o && !$('.pill.warn', tr)); }); };
  on(el, '#q', filter, 'input'); on(el, '#onlyOpen', filter, 'change');

  on(el, '#bulk', async (btn) => {
    const ids = $$('tbody tr', el).filter((tr) => !tr.hidden && $('[data-n]', tr)).map((tr) => $('[data-n]', tr).dataset.n);
    if (!ids.length) throw new Error('Niemand in der Liste');
    const v = await dialog(`Tickets für ${ids.length} Personen`, [{ n: 'anzahl', label: 'Anzahl pro Person', type: 'number', value: 1 },
      { n: 'art', label: 'Wie?', type: 'select', value: 'add', options: [['add', 'Zusätzlich hinzufügen'], ['set', 'Auf genau diese Anzahl setzen']] },
      { n: 'frei', label: 'Direkt als bezahlt freischalten (auch für Freikarten)', type: 'checkbox' }], 'Übernehmen', 'Mit der Suche kannst du vorher z. B. nur eine Klasse auswählen.');
    if (!v) return;
    const n = Math.floor(v.anzahl);
    if (!(n >= 0 && n <= 100) || (v.art === 'add' && !n)) throw new Error('Bitte eine Anzahl bis 100 eingeben');
    btn.disabled = true;
    let done = 0;
    try {
      for (const sid of ids) {
        const o = orders.find((x) => x.student_id === sid), alt = o?.genehmigt || 0, have = o?.freigeschaltet || 0;
        const genehmigt = v.art === 'add' ? alt + n : Math.max(have, n); // gezahltes bleibt erhalten
        
        const offen = wartet(o) && o.anzahl > genehmigt;
        const patch = { genehmigt, anzahl: offen ? o.anzahl : genehmigt, geprueft: !offen };
        let id = o?.id;
        if (o) await DB.update('ticket_orders', id, patch);
        else if (genehmigt) id = (await DB.insert('ticket_orders', { event_id: e.id, student_id: sid, freigeschaltet: 0, ...patch })).id;
        // nur neu hinzugefügte als bezahlt markieren
        const neu = Math.max(0, genehmigt - alt);
        if (v.frei && neu) await DB.rpc('set_released', { p_order: id, p_anzahl: have + neu });
        done++;
      }
      toast(`Für ${done} Personen übernommen`);
    } catch (err) {
      toast(`Abgebrochen nach ${done} von ${ids.length}: ${err.message}`, true);
    }
    await refresh();
  });
  const eingabe = (sid) => Math.max(0, Math.floor(Number($(`[data-n="${sid}"]`, el).value) || 0));
  // Genehmigen
  const genehmige = async (sid) => {
    const o = orders.find((x) => x.student_id === sid), n = Math.max(o?.freigeschaltet || 0, eingabe(sid));
    if (o && n <= o.anzahl) await DB.rpc('approve_order', { p_order: o.id, p_anzahl: n });
    else if (o) await DB.update('ticket_orders', o.id, { anzahl: n, genehmigt: n, geprueft: true });
    else if (n) await DB.insert('ticket_orders', { event_id: e.id, student_id: sid, anzahl: n, genehmigt: n, geprueft: true, freigeschaltet: 0 });
  };
  // Weitere Tickets (bei Sch)
  on(el, '[data-add]', async (b) => {
    const sid = b.dataset.add, st = names.find((x) => x.id === sid);
    const v = await dialog(`Tickets für ${voll(st)} hinzubuchen`, [{ n: 'anzahl', label: 'Wie viele zusätzlich?', type: 'number', value: 1 },
      { n: 'bezahlt', label: 'Schon bezahlt', type: 'checkbox' }], 'Hinzubuchen');
    if (!v) return;
    const n = Math.floor(v.anzahl);
    if (!(n >= 1 && n <= 50)) throw new Error('Bitte eine Anzahl von 1 bis 50 eingeben');
    let o = orders.find((x) => x.student_id === sid);
    const genehmigt = (o?.genehmigt || 0) + n, have = o?.freigeschaltet || 0;
    const patch = { genehmigt, anzahl: Math.max(o?.anzahl || 0, genehmigt), geprueft: !(wartet(o) && o.anzahl > genehmigt) }; // offene größere Anfrage bleibt offen
    if (o) await DB.update('ticket_orders', o.id, patch);
    else o = await DB.insert('ticket_orders', { event_id: e.id, student_id: sid, freigeschaltet: 0, ...patch });
    if (v.bezahlt) await DB.rpc('set_released', { p_order: o.id, p_anzahl: have + n });
    toast(`${n} ${n === 1 ? 'Ticket' : 'Tickets'} für ${voll(st)} hinzugebucht${v.bezahlt ? ' und freigeschaltet' : ''}`);
    await refresh();
  });
  on(el, '[data-n]', async (i) => {
    
    if (wartet(orders.find((x) => x.student_id === i.dataset.n))) return;
    await genehmige(i.dataset.n); await refresh();
  }, 'change');
  on(el, '[data-ok]', async (b) => { await genehmige(orders.find((x) => x.id === b.dataset.ok).student_id); toast('Genehmigt'); await refresh(); });
  on(el, '#approveAll', async () => {
    const list = $$('tbody tr', el).filter((tr) => !tr.hidden && $('[data-ok]', tr)).map((tr) => $('[data-n]', tr).dataset.n);
    if (!list.length) throw new Error('Keine offene Anfrage angezeigt');
    if (!(await confirmBox(`${list.length} Anfrage(n) mit der eingetragenen Anzahl genehmigen?`))) return;
    for (const sid of list) await genehmige(sid);
    toast(`${list.length} genehmigt`); await refresh();
  });
  // Teilzahlung
  on(el, '[data-bez]', async (i) => {
    const o = orders.find((x) => x.id === i.dataset.bez), n = Number(i.value);
    if (i.value === '' || !Number.isInteger(n) || n < 0 || n > o.genehmigt) { i.value = o.freigeschaltet; throw new Error(`Bitte eine Zahl von 0 bis ${o.genehmigt} eingeben`); }
    if (n < o.freigeschaltet && !(await confirmBox(`Nur noch ${n} statt ${o.freigeschaltet} als bezahlt eintragen? Überzählige, nicht eingecheckte QR-Codes werden ungültig.`))) { i.value = o.freigeschaltet; return; }
    await DB.rpc('set_released', { p_order: o.id, p_anzahl: n });
    toast(`${n} von ${o.genehmigt} bezahlt`); await refresh();
  }, 'change');
  on(el, '[data-pay]', async (b) => { const o = orders.find((x) => x.id === b.dataset.pay); await DB.rpc('set_released', { p_order: o.id, p_anzahl: o.genehmigt }); toast('Freigeschaltet'); refresh(); });
  on(el, '[data-undo]', async (b) => { if (await confirmBox('Freischaltung zurücknehmen? Nicht eingecheckte QR-Codes werden ungültig.')) { await DB.rpc('set_released', { p_order: b.dataset.undo, p_anzahl: 0 }); refresh(); } });
  on(el, '[data-qr]', (b) => printDoc(ticketCards(all.filter((t) => t.order_id === b.dataset.qr), e)));
  on(el, '#qrAll', () => (all.length ? printDoc(ticketCards([...all].sort((a, b) => a.inhaber.localeCompare(b.inhaber, 'de')), e)) : toast('Noch keine freigeschalteten Tickets')));
  on(el, '#listPdf', () => printDoc(html`<h2>Ticketliste ${e.titel}</h2>${table(['Name', 'Klasse', 'Angefragt', 'Genehmigt', 'Bezahlt'], names.map((s) => [s, orders.find((o) => o.student_id === s.id)]).filter(([, o]) => o?.anzahl).map(([s, o]) => [voll(s), s.klasse, o.anzahl, o.genehmigt, o.freigeschaltet]).concat(gaeste.map((s) => [s.vorname, s.klasse, '–', s.menge, s.bezahlt ? s.menge : 0])))}`));
};

// - Umfragen -
const ARTEN = [['auswahl', 'Auswahl'], ['rang', 'Rangliste'], ['skala', 'Bewertung 1–5'], ['text', 'Freitext']];
const pollOffen = (p) => p.offen && (!p.offen_bis || new Date(p.offen_bis) > new Date());
const pollInfo = (p) => [p.typ === 'rang' ? 'In deiner Reihenfolge antippen' : p.typ === 'auswahl' && p.mehrfach ? (p.max_auswahl ? `Bis zu ${p.max_auswahl} Antworten` : 'Mehrere Antworten möglich') : '',
  p.anonym ? 'anonym' : '', !pollOffen(p) ? 'geschlossen' : p.offen_bis ? `bis ${zeitpunkt(p.offen_bis)}` : ''].filter(Boolean).join(' · ');
// Eingabe
function pollFelder(p, mine, erg, weg) {
  const a = mine?.auswahl || [], zu = !pollOffen(p), n = erg?.stimmen || 0;
  const wert = (i) => { const z = erg?.zahlen?.[i] || 0, max = p.typ === 'rang' ? n * p.optionen.length : n; return [z, max ? (z / max) * 100 : 0]; };
  const stand = (i) => { if (!erg) return ''; const [z, pr] = wert(i); return html`<em>${p.typ === 'rang' ? `${z} P.` : `${z} · ${Math.round(pr)} %`}</em><i class="bar" style="width:${pr}%"></i>`; };
  const x = (i) => (weg && p.optionen.length > 2 ? html`<button type="button" class="x" data-optweg="${i}" aria-label="„${p.optionen[i]}“ entfernen">×</button>` : '');
  if (p.typ === 'text') return html`<textarea name="antwort" rows="3" maxlength="1000" aria-label="${p.frage}" ${zu ? 'disabled' : ''}>${mine?.antwort || ''}</textarea>`;
  if (p.typ === 'skala') {
    const schnitt = n ? erg.zahlen.reduce((s, z, i) => s + z * (i + 1), 0) / n : 0, hoch = Math.max(1, ...(erg?.zahlen || []));
    return html`<div class="skala">${[1, 2, 3, 4, 5].map((k) => html`<label><input type="radio" name="o" value="${k}" ${a[0] === k ? 'checked' : ''} ${zu ? 'disabled' : ''}><span>${k}</span></label>`)}</div>
      ${p.optionen.length === 2 ? html`<div class="skalatext"><span>${p.optionen[0]}</span><span>${p.optionen[1]}</span></div>` : ''}
      ${n ? html`<div class="verteilung">${erg.zahlen.map((z) => html`<i style="height:${(z / hoch) * 100}%"></i>`)}</div><p class="muted">Durchschnitt <b>${schnitt.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b></p>` : ''}`;
  }
  if (p.typ === 'rang') return html`<div class="rang" data-folge="${a.join(',')}">${p.optionen.map((o, i) => html`<div class="option"><button type="button" class="rangknopf" data-rang="${i}" ${zu ? 'disabled' : ''}><b class="nr">${a.includes(i) ? a.indexOf(i) + 1 : ''}</b><span>${o}</span></button>${stand(i)}${x(i)}</div>`)}</div>`;
  return html`${p.optionen.map((o, i) => html`<label class="option"><input type="${p.mehrfach ? 'checkbox' : 'radio'}" name="o" value="${i}" ${a.includes(i) ? 'checked' : ''} ${zu ? 'disabled' : ''}><span>${o}</span>${stand(i)}${x(i)}</label>`)}
    ${p.eigene && !zu ? html`<input name="eigene" maxlength="80" class="wide" placeholder="Eigene Antwort" aria-label="Eigene Antwort">` : ''}`;
}
// Rangliste
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rang]'); if (!b) return;
  const box = b.closest('.rang'), i = b.dataset.rang; let f = box.dataset.folge ? box.dataset.folge.split(',') : [];
  f = f.includes(i) ? f.filter((x) => x !== i) : [...f, i]; box.dataset.folge = f.join(',');
  $$('[data-rang]', box).forEach((k) => { $('.nr', k).textContent = f.includes(k.dataset.rang) ? f.indexOf(k.dataset.rang) + 1 : ''; });
});
async function stimmeAb(f, p,) {
  let a = [], antwort = null;
  if (p.typ === 'text') antwort = f.antwort.value.trim();
  else if (p.typ === 'rang') a = $('.rang', f).dataset.folge.split(',').filter(Boolean).map(Number);
  else { a = $$('input[name=o]:checked', f).map((i) => Number(i.value)); antwort = f.eigene?.value.trim() || null; }
  if (!a.length && !antwort) throw new Error(p.typ === 'text' ? 'Bitte etwas schreiben' : 'Bitte etwas auswählen');
  if (p.typ === 'auswahl' && p.mehrfach && p.max_auswahl && a.length + (antwort ? 1 : 0) > p.max_auswahl) throw new Error(`Höchstens ${p.max_auswahl} Antworten`);
  await DB.rpc('vote', { p_poll: p.id, p_auswahl: a, p_antwort: antwort });
}

Tabs.umfragen = async (el, e) => {
  const kom = isKom();
  const [polls, votes, erg, leute] = await Promise.all([DB.list('polls', { event_id: e.id }), DB.list('poll_votes'), DB.rpc('poll_results', { p_event: e.id }), kom ? DB.list('students') : []]);
  polls.sort((a, b) => pollOffen(b) - pollOffen(a) || b.created_at.localeCompare(a.created_at));
  const alle = leute.filter((s) => s.rolle !== 'admin').sort(nachName);
  put(el, html`${kom ? html`<button class="primary" id="new">+ Umfrage</button>` : ''}${polls.length ? '' : empty('Noch keine Umfragen.')}
    <div class="umfragen">${polls.map((p) => {
      const r = erg.find((x) => x.id === p.id), mine = votes.find((x) => x.poll_id === p.id && x.student_id === ME.id), info = [pollInfo(p);
      return html`<form class="card" data-vote="${p.id}"><h3>${p.frage}</h3>${info ? html`<p class="muted">${info}</p>` : ''}
        ${pollFelder(p, mine, r, kom)}
        ${r?.texte?.length ? html`<details class="texte"><summary>${r.texte.length} ${r.texte.length === 1 ? 'Antwort' : 'Antworten'}</summary><ul>${r.texte.map((t) => html`<li class="pre">${t}</li>`)}</ul></details>` : ''}
        <div class="row">${pollOffen(p) ? html`<button class="primary">${mine ? 'Ändern' : p.typ === 'text' ? 'Absenden' : 'Abstimmen'}</button>` : ''}
          ${kom ? html`<button type="button" data-teilen="${p.id}">Teilen</button><button type="button" data-edit="${p.id}">Bearbeiten</button><button type="button" data-csv="${p.id}">Als CSV</button><button type="button" class="ghost" data-del="${p.id}">Löschen</button>` : ''}</div>
        ${kom ? html`<p class="beteiligung">${p.anonym ? html`<span>${anzahl}</span>` : html`<button type="button" class="link" data-wer="${p.id}">${anzahl}</button>`}</p>` : r?.stimmen ? html`<p class="beteiligung">${r.stimmen} ${r.stimmen === 1 ? 'Stimme' : 'Stimmen'}</p>` : ''}</form>`;
    })}</div>`);
  const fields = (p = {}, has = false) => [{ n: 'frage', label: 'Frage', value: p.frage, required: true },
    ...(has ? [] : [{ n: 'typ', label: 'Art', type: 'select', value: p.typ || 'auswahl', options: ARTEN }]),
    ...(!has || ['auswahl', 'rang'].includes(p.typ) ? [{ n: 'opts', label: 'Antworten, eine pro Zeile', type: 'textarea', value: p.typ === 'skala' ? '' : (p.optionen || []).join('\n'), required: true, wenn: has ? null : ['typ', 'auswahl', 'rang'] }] : []),
    ...(!has || p.typ === 'skala' ? [{ n: 'von', label: '1 bedeutet (optional)', value: p.typ === 'skala' ? p.optionen?.[0] : '', wenn: has ? null : ['typ', 'skala'] }, { n: 'bis', label: '5 bedeutet (optional)', value: p.typ === 'skala' ? p.optionen?.[1] : '', wenn: has ? null : ['typ', 'skala'] }] : []),
    ...(!has || p.typ === 'auswahl' ? [{ n: 'mehrfach', label: 'Mehrere Antworten', type: 'checkbox', value: p.mehrfach, wenn: has ? null : ['typ', 'auswahl'] },
      { n: 'max_auswahl', label: 'Höchstens (leer = beliebig viele)', type: 'number', value: p.max_auswahl, wenn: ['mehrfach', 'true'] },
      { n: 'eigene', label: 'Eigene Antworten erlauben', type: 'checkbox', value: p.eigene, wenn: has ? null : ['typ', 'auswahl'] }] : []),
    ...(!has || p.typ !== 'text' ? [{ n: 'ergebnis', label: 'Ergebnis sehen', type: 'select', value: p.ergebnis || 'komitee', options: [['komitee', 'Nur Komitee'], ['abgestimmt', 'Alle, die abgestimmt haben'], ['alle', 'Alle, sofort']], wenn: has ? null : ['typ', 'auswahl', 'rang', 'skala'] }] : []),
    { n: 'offen_bis', label: 'Abstimmen bis (optional)', type: 'datetime-local', value: alsEingabe(p.offen_bis) },
    ...(has && p.anonym ? [] : [{ n: 'anonym', label: 'Anonym, auch für das Komitee', type: 'checkbox', value: p.anonym }]),
    { n: 'offen', label: 'Offen', type: 'checkbox', value: p.offen ?? true }];
  const read = (v, alt = {}) => {
    const typ = v.typ || alt.typ || 'auswahl', { opts, von, bis, ...r } = v;
    if (typ === 'auswahl' || typ === 'rang') { r.optionen = [...new Set(opts.split('\n').map((x) => x.trim()).filter(Boolean))]; if (r.optionen.length < 2) throw new Error('Mindestens zwei Antworten'); }
    else r.optionen = typ === 'skala' && (von || bis) ? [von || '', bis || ''] : [];
    if (typ !== 'auswahl') Object.assign(r, { mehrfach: false, eigene: false });
    r.max_auswahl = r.mehrfach && Math.floor(v.max_auswahl) > 0 ? Math.floor(v.max_auswahl) : null;
    if (typ === 'text') r.ergebnis = 'komitee';
    r.offen_bis = v.offen_bis ? new Date(v.offen_bis).toISOString() : null;
    return r;
  };
  const poll = (b) => polls.find((p) => p.id === (b.dataset.edit || b.dataset.del || b.dataset.csv || b.dataset.wer || b.dataset.teilen || b.closest('[data-vote]').dataset.vote));
  on(el, '#new', async () => { const v = await dialog('Neue Umfrage', fields(), 'Erstellen'); if (v) { await DB.insert('polls', { event_id: e.id, ...read(v) }); refresh(); } });
  on(el, '[data-edit]', async (b) => {
    const p = poll(b), has = (erg.find((x) => x.id === p.id)?.stimmen || 0) > 0, liste = has && ['auswahl', 'rang'].includes(p.typ);
    const v = await dialog('Umfrage bearbeiten', fields(p, has), 'Speichern', liste ? 'Es gibt schon Stimmen: Antworten nur umformulieren oder unten ergänzen. Löschen geht über das × in der Umfrage.' : '');
    if (!v) return;
    const r = read(v, p); if (liste && r.optionen.length < p.optionen.length) throw new Error('Antworten bitte über das × löschen');
    await DB.update('polls', p.id, r); refresh();
  });
  on(el, '[data-del]', async (b) => { if (await confirmBox('Umfrage löschen?')) { await DB.remove('polls', b.dataset.del); refresh(); } });
  on(el, '[data-optweg]', async (b, ev) => {
    ev.preventDefault(); const p = poll(b), i = Number(b.dataset.optweg);
    if (await confirmBox(`„${p.optionen[i]}“ mit allen Stimmen dafür entfernen?`)) { await DB.rpc('poll_remove_option', { p_poll: p.id, p_index: i }); refresh(); }
  });
  const antwortText = (p, v) => (p.typ === 'text' ? v.antwort : p.typ === 'skala' ? String(v.auswahl[0]) : v.auswahl.map((i, k) => (p.typ === 'rang' ? `${k + 1}. ` : '') + p.optionen[i]).join(', '));
  on(el, '[data-wer]', (b) => {
    const p = poll(b), v = votes.filter((x) => x.poll_id === p.id), fehlt = alle.filter((s) => !v.some((x) => x.student_id === s.id));
    const da = leute.filter((s) => v.some((x) => x.student_id === s.id)).sort(nachName), gaeste = v.filter((x) => !x.student_id).sort((a, c) => (a.gast_name || '').localeCompare(c.gast_name || '', 'de'));
    fensterZeigen(p.frage, html`<div class="wer">${da.length ? html`<h4>Abgestimmt</h4><dl>${da.map((s) => html`<dt>${voll(s)}</dt><dd>${antwortText(p, v.find((x) => x.student_id === s.id))}</dd>`)}</dl>` : ''}
  });
  on(el, '[data-csv]', (b) => {
    const p = poll(b), r = erg.find((x) => x.id === p.id), v = votes.filter((x) => x.poll_id === p.id);
    if (!r?.stimmen) throw new Error('Noch keine Stimmen');
    const zelle = (x) => `"${String(x ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`; // führendes = usw. entschärfen
    const kopf = p.typ === 'text' ? [['Antwort'], ...r.texte.map((t) => [t])] : [['Antwort', p.typ === 'rang' ? 'Punkte' : 'Stimmen'], ...(p.typ === 'skala' ? [1, 2, 3, 4, 5] : p.optionen).map((o, i) => [o, r.zahlen[i]])];
    const einzeln = p.anonym ? [] : [[], ['Name', 'Klasse', 'Antwort'], ...v.map((x) => { const s = leute.find((y) => y.id === x.student_id); return x.student_id ? [voll(s), s?.klasse, antwortText(p, x)] : [x.gast_name || 'Ohne Namen', 'Link', antwortText(p, x)]; })];
    saveFile(new Blob(['\ufeff' + [[p.frage], [], ...kopf, ...einzeln].map((z) => z.map(zelle).join(';')).join('\r\n')], { type: 'text/csv' }), dateiname('Umfrage', p.frage).slice(0, 60) + '.csv');
  });
  on(el, '[data-vote]', async (f) => { await stimmeAb(f, poll(f)); toast('Gespeichert'); refresh(); }, 'submit');
};

const overlaps = (a, b) => { const [a1, a2] = times(a), [b1, b2] = times(b); return a1 < b2 && b1 < a2; };
Tabs.schichten = async (el, e) => {
  const [allShifts, assigns, names] = await Promise.all([DB.list('shifts'), DB.list('shift_assignments'), DB.rpc('student_names')]);
  const shifts = allShifts.filter((s) => s.event_id === e.id).sort((a, b) => (a.tag + a.von).localeCompare(b.tag + b.von));
  names.sort(nachName);
  const of = (s) => assigns.filter((a) => a.shift_id === s.id);
  const nameOf = (id) => voll(names.find((n) => n.id === id));
  put(el, html`${isKom() ? html`<div class="row"><button class="primary" id="new">+ Schicht</button><button id="auto">Automatisch füllen</button><button id="print">Drucken</button></div>` : ''}
    ${shifts.length ? '' : empty('Noch keine Schichten.')}<div class="grid">${shifts.map((s) => {
      const a = of(s), own = a.find((x) => x.student_id === ME.id), mine = !!own;
      return html`<div class="card"><span class="date">${datum(s.tag)} · ${uhr(s.von)}–${uhr(s.bis)}</span><h3>${s.titel}</h3><span class="pill ${a.length >= s.plaetze ? 'ok' : 'warn'}">${a.length}/${s.plaetze} besetzt</span>
        <ul class="chips">${a.map((x) => html`<li class="${x.tausch ? 'swap' : ''}">${nameOf(x.student_id)}${x.tausch ? ' ⇄' : ''}${isKom() ? html`<button data-rm="${x.id}" aria-label="Entfernen">×</button>` : ''}</li>`)}</ul>
        ${a.filter((x) => x.tausch && !mine && SETTINGS.tausch_erlaubt !== false).map((x) => html`<button class="wide" data-take="${x.id}">Von ${nameOf(x.student_id)} übernehmen</button>`)}
        <div class="row">${mine ? html`${SETTINGS.tausch_erlaubt === false && !own.tausch ? '' : html`<button data-offer="${s.id}" data-v="${own.tausch ? '' : '1'}">${own.tausch ? 'Tauschangebot zurückziehe' : 'Zum Tausch anbieten'}</button>`}
          ${SETTINGS.austragen_erlaubt !== false ? html`<button class="ghost" data-leave="${s.id}">Austragen</button>` : ''}` : a.length < s.plaetze ? html`<button class="primary" data-join="${s.id}">Eintragen</button>` : ''}
          ${isKom() ? html`<button data-assign="${s.id}">Zuweisen</button><button class="ghost" data-del="${s.id}">Löschen</button>` : ''}</div></div>`;
    })}</div>`);
  on(el, '#new', async () => {
    const v = await dialog('Neue Schicht', [{ n: 'titel', label: 'Was?', required: true }, { n: 'tag', label: 'Tag', type: 'date', value: e.start_date, required: true },
      { n: 'von', label: 'Von', type: 'time', value: '18:00', required: true }, { n: 'bis', label: 'Bis', type: 'time', value: '20:00', required: true }, { n: 'plaetze', label: 'Personen', type: 'number', value: 2 }]);
    if (v) { await DB.insert('shifts', { event_id: e.id, ...v, plaetze: Math.max(1, v.plaetze) }); refresh(); }
  });
  on(el, '[data-join]', async (b) => { await DB.rpc('join_shift', { p_shift: b.dataset.join }); refresh(); });
  on(el, '[data-leave]', async (b) => { await DB.rpc('leave_shift', { p_shift: b.dataset.leave }); refresh(); });
  on(el, '[data-offer]', async (b) => { await DB.rpc('offer_shift', { p_shift: b.dataset.offer, p_offer: !!b.dataset.v }); refresh(); });
  on(el, '[data-take]', async (b) => { await DB.rpc('take_shift', { p_assignment: b.dataset.take }); toast('Schicht übernommen'); refresh(); });
  on(el, '[data-rm]', async (b) => { await DB.remove('shift_assignments', b.dataset.rm); refresh(); });
  on(el, '[data-del]', async (b) => { if (await confirmBox('Schicht löschen?')) { await DB.remove('shifts', b.dataset.del); refresh(); } });
  on(el, '[data-assign]', async (b) => {
    const s = shifts.find((x) => x.id === b.dataset.assign), have = new Set(of(s).map((a) => a.student_id));
    const v = await dialog('Person zuweisen', [{ n: 'id', label: 'Aus der Schülerliste', type: 'select', options: names.filter((n) => !have.has(n.id)).map((n) => [n.id, `${voll(n)} (${n.klasse})`]) }], 'Zuweisen');
    if (v?.id) { await DB.insert('shift_assignments', { shift_id: s.id, student_id: v.id }); refresh(); }
  });
  on(el, '#auto', async () => {
    if (!(await confirmBox('Freie Plätze werden mit den Leuten gefüllt, die bisher am wenigsten Schichten haben.'))) return;
    const plan = assigns.map((a) => ({ ...a }));
    let n = 0;
    for (const s of shifts) {
      let free = s.plaetze - plan.filter((a) => a.shift_id === s.id).length;
      const load = (id) => plan.filter((a) => a.student_id === id).length;
      const cands = names.filter((p) => !plan.some((a) => a.student_id === p.id && allShifts.some((x) => x.id === a.shift_id && (x.id === s.id || overlaps(x, s)))))
        .map((p) => [p, load(p.id), Math.random()]).sort((a, b) => a[1] - b[1] || a[2] - b[2]);
      for (const [p] of cands) { if (free-- <= 0) break; const row = { shift_id: s.id, student_id: p.id }; await DB.insert('shift_assignments', row); plan.push(row); n++; }
    }
    toast(`${n} Plätze besetzt`); refresh();
  });
  on(el, '#print', () => printDoc(html`<h2>Schichtplan ${e.titel}</h2>${table(['Tag', 'Zeit', 'Schicht', 'Personen'], shifts.map((s) => [datum(s.tag), `${uhr(s.von)}–${uhr(s.bis)}`, s.titel, of(s).map((a) => nameOf(a.student_id)).join(', ')]))}`));
};
