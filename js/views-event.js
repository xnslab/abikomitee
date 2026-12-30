'use strict';
const Tabs = {}; 
Views.event = async (el, id, tab, sub) => {
  const e = (await DB.list('events', { id }))[0];
  if (!e) { put(el, empty('Event nicht gefunden.')); return; }
  const tabs = [['einlass', 'Einlass', isStaff()], ['info', 'Übersicht', true], ['tickets', 'Tickets', true], ['umfragen', 'Umfragen', true], ['schichten', 'Schichtplan', true],
    ['kasse', 'Kasse', isStaff()], ['sitzplan', 'Sitzplan', isKom()], ['aufgaben', 'Aufgaben', isKom()], ['finanzen', 'Finanzen', isKom()]]
    .filter((t) => t[2] && (t[0] === 'einlass' ? hat(e, 'tickets') || hat(e, 'kasse') : t[0] === 'info' || hat(e, t[0])));
  const cur = tabs.some((t) => t[0] === tab) ? tab : 'info';
  put(el, html`<a class="back" href="#/">← Alle Events</a><div class="head"><div><h1>${e.titel}</h1><span class="muted">${zeitraum(e)}${e.ort ? ' · ' + e.ort : ''}</span></div></div>
    <div class="navwrap tabwrap"><nav class="tabs">${tabs.map(([k, l]) => html`<a href="#/event/${e.id}/${k}" class="${k === cur ? 'on' : ''}">${l}</a>`)}</nav></div><section id="tab"></section>`);
  navHint($('.tabs', el), $('.tabwrap', el));
  await Tabs[cur]($('#tab', el), e, sub);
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
async function stimmeAb(f, p, link) {
  let a = [], antwort = null;
  if (p.typ === 'text') antwort = f.antwort.value.trim();
  else if (p.typ === 'rang') a = $('.rang', f).dataset.folge.split(',').filter(Boolean).map(Number);
  else { a = $$('input[name=o]:checked', f).map((i) => Number(i.value)); antwort = f.eigene?.value.trim() || null; }
  if (!a.length && !antwort) throw new Error(p.typ === 'text' ? 'Bitte etwas schreiben' : 'Bitte etwas auswählen');
  if (p.typ === 'auswahl' && p.mehrfach && p.max_auswahl && a.length + (antwort ? 1 : 0) > p.max_auswahl) throw new Error(`Höchstens ${p.max_auswahl} Antworten`);
  if (link) await DB.rpc('shared_vote', { p_token: link.token, p_geraet: link.geraet, p_name: f.gastname?.value.trim() || null, p_auswahl: a, p_antwort: antwort });
  else await DB.rpc('vote', { p_poll: p.id, p_auswahl: a, p_antwort: antwort });
}

let linkGeraet = null, frischAbgestimmt = false;
function geraetId() {
  if (linkGeraet) return linkGeraet;
  try { linkGeraet = localStorage.getItem('abi-geraet'); } catch {}
  if (!linkGeraet) { linkGeraet = crypto.randomUUID(); try { localStorage.setItem('abi-geraet', linkGeraet); } catch {} }
  return linkGeraet;
}
Views.umfrage = async (token) => {
  const link = { token, geraet: geraetId() }, gueltig = /^[0-9a-z-]{6,36}$/i.test(token || '');
  const [br, d] = await Promise.all([DB.rpc('public_branding').catch(() => null), gueltig ? DB.rpc('shared_poll', { p_token: token, p_geraet: link.geraet }) : null]);
  const name = br?.app_name || 'Abikomitee', seite = (inhalt) => put($('#app'), html`<main class="geteilt"><a class="brand" href="#/">${brandMark(br)}${name}</a>${inhalt}</main>${FOOT()}`);
  document.title = d ? `${d.umfrage.frage} – ${name}` : name; favicon(br?.logo || '', name);
  if (!d) return seite(html`<div class="card"><h1>Umfrage nicht gefunden</h1><p class="muted">Der Link ist nicht mehr gültig.</p></div>`);
  const p = d.umfrage, info = pollInfo(p), v = d.stimme, r = d.ergebnis;
  if (v) return seite(html`<div class="card"><div class="fertig ${frischAbgestimmt ? 'pop' : ''}"><div class="ring">${new Safe(CHECK)}</div><h1>Du hast teilgenommen</h1><p class="muted">${p.frage}</p></div>
    ${r ? html`<div class="ergebnis">${pollFelder({ ...p, offen: false }, v, r)}<p class="beteiligung">${r.stimmen} ${r.stimmen === 1 ? 'Stimme' : 'Stimmen'}</p></div>` : ''}</div>`);
  seite(html`<form class="card" id="gf"><p class="muted">${d.event}</p><h1>${p.frage}</h1>${info ? html`<p class="muted">${info}</p>` : ''}
    ${pollFelder(p, v, r)}
    ${pollOffen(p) && !p.anonym && !d.konto ? html`<label class="field"><span>Dein Name</span><input name="gastname" required maxlength="60" autocomplete="name" ></label>` : ''}
    ${pollOffen(p) ? html`<button class="primary wide">${p.typ === 'text' ? 'Absenden' : 'Abstimmen'}</button>` : ''}</form>`);
  on(document, '#gf', async (f) => { await stimmeAb(f, p, link); frischAbgestimmt = true; try { await route(); scrollTo(0, 0); } finally { frischAbgestimmt = false; } }, 'submit');
};
const pollLink = (p) => `${location.origin}${location.pathname.replace(/index\.html$/, '')}#u/${p.kurz}`;
const kurzCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');

Views.polls = async (el, sub) => {
  const [events, polls, votes] = await Promise.all([DB.list('events'), DB.list('polls'), DB.list('poll_votes', { student_id: ME.id })]);
  const ev = (p) => events.find((e) => e.id === p.event_id), kom = isKom(), dabei = (p) => votes.some((v) => v.poll_id === p.id);
  const heute = new Date().toLocaleDateString('sv'), vorbei = (e) => (e.end_date || e.start_date) < heute;
  const wahl = events.filter((e) => hat(e, 'umfragen')).sort((a, b) => vorbei(a) - vorbei(b) || a.start_date.localeCompare(b.start_date));
  if (sub === 'neu' && kom && wahl.length) return umfrageEditor(el, wahl[0], 'neu', wahl);
  const offen = polls.filter((p) => ev(p) && hat(ev(p), 'umfragen') && pollOffen(p) && (kom || !p.nur_link))
    .sort((a, b) => dabei(a) - dabei(b) || (a.offen_bis || '9').localeCompare(b.offen_bis || '9') || b.created_at.localeCompare(a.created_at));
  put(el, html`<div class="head"><h1>Umfragen</h1>${kom && wahl.length ? html`<a class="btn primary" href="#/umfragen/neu">+ Umfrage</a>` : ''}</div>
    ${offen.length ? html`<ul class="events">${offen.map((p) => html`<li><a href="#/event/${p.event_id}/umfragen"><span class="what"><b>${p.frage}</b><span class="muted">${ev(p).titel}${p.offen_bis ? ` · bis ${zeitpunkt(p.offen_bis)}` : ''}</span></span>
      <span class="state">${kom && p.nur_link ? html`<span class="pill">${p.kurz || p.teilen ? 'nur über den Link' : 'nicht angezeigt'}</span>` : ''}${dabei(p) ? html`<span class="pill ok">Abgestimmt</span>` : ''}</span></a></li>`)}</ul>` : empty('Gerade keine offenen Umfragen.')}`);
};

const ARTBILD = {
  auswahl: '<circle cx="5" cy="6" r="2.5"/><circle cx="5" cy="17" r="2.5"/><path d="M11 6h10M11 17h10"/>',
  rang: '<path d="M4 20v-6h5v6M9 20V6h6v14M15 20v-9h5v9M2 20h20"/>',
  skala: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>',
  text: '<path d="M4 6h16M4 12h16M4 18h9"/>',
};
async function umfrageEditor(el, e, id, wahl) {
  const neu = id === 'neu', liste = wahl ? '#/umfragen' : `#/event/${e.id}/umfragen`;
  const [alt, erg] = neu ? [null, []] : await Promise.all([DB.list('polls', { id }).then((r) => r[0]), DB.rpc('poll_results', { p_event: e.id })]);
  if (!neu && !alt) { put(el, empty('Umfrage nicht gefunden.')); return; }
  const p = alt || { frage: '', typ: 'auswahl', optionen: [], mehrfach: false, max_auswahl: null, eigene: false, offen: true, offen_bis: null, ergebnis: 'komitee', anonym: false, nur_link: false };
  const fest = (erg.find((x) => x.id === id)?.stimmen || 0) > 0;
  let texte = ['auswahl', 'rang'].includes(p.typ) ? [...p.optionen] : [], alteZahl = fest ? texte.length : 0, dirty = false;
  while (texte.length < 2) texte.push('');
  const schalter = (n, l, an, attr = '') => html`<label class="schalter" data-feld="${n}"><span>${l}</span><input type="checkbox" role="switch" name="${n}" ${an ? 'checked' : ''} ${attr}></label>`;
  put(el, html`<a class="back zurueck" href="${liste}">← Umfragen</a><form id="ue" class="editor"><div class="ed-form">
      ${wahl ? html`<section class="card ed-opt"><label class="schalter"><span>Event</span><select name="event">${wahl.map((x) => html`<option value="${x.id}">${x.titel}</option>`)}</select></label></section>` : ''}
      <section class="card"><input name="frage" class="ed-frage" placeholder="Frage" aria-label="Frage" value="${p.frage}" required maxlength="200" autocomplete="off">
        <div class="arten" role="radiogroup" aria-label="Art">${ARTEN.map(([k, l]) => html`<label><input type="radio" name="typ" value="${k}" ${p.typ === k ? 'checked' : ''} ${fest ? 'disabled' : ''}><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${new Safe(ARTBILD[k])}</svg>${l}</span></label>`)}</div></section>
      <section class="card" data-fuer="auswahl rang"><h3>Antworten</h3><ol class="ed-liste"></ol><button type="button" id="mehr">+ Antwort</button></section>
      <section class="card" data-fuer="skala"><h3>Beschriftung</h3><div class="cols"><label class="field"><span>1 bedeutet</span><input name="von" maxlength="40" value="${p.typ === 'skala' ? p.optionen[0] : ''}"></label><label class="field"><span>5 bedeutet</span><input name="bis" maxlength="40" value="${p.typ === 'skala' ? p.optionen[1] : ''}"></label></div></section>
      <section class="card ed-opt" data-fuer="auswahl">${schalter('mehrfach', 'Mehrere Antworten', p.mehrfach)}
        <label class="schalter" data-feld="max"><span>Höchstens</span><input type="number" name="max" min="2" max="40" class="num" placeholder="alle" value="${p.max_auswahl}"></label>
        ${schalter('eigene', 'Eigene Antworten erlauben', p.eigene)}</section>
      <section class="card ed-opt">${schalter('sichtbar', html`Allen Schülern anzeigen<small>Wenn diese Option aktiviert wird, wird allen Schülern die Umfrage auf der Start- und Eventseite angezeigt. Sollen Umfragen nur per Link erreichbar sein (z.&nbsp;B. für Lehrer), diese Option ausschalten.</small>`, !p.nur_link)}${schalter('offen', 'Abstimmen möglich', p.offen)}
        <label class="schalter" data-feld="frist"><span>Endet am</span><input type="datetime-local" name="offen_bis" value="${alsEingabe(p.offen_bis)}"></label>
        ${schalter('anonym', 'Anonym, auch für das Komitee', p.anonym, fest && p.anonym ? 'disabled' : '')}
        <label class="schalter" data-fuer="auswahl rang skala"><span>Ergebnis sehen</span><select name="ergebnis">${[['komitee', 'Nur Komitee'], ['abgestimmt', 'Wer abgestimmt hat'], ['alle', 'Alle, sofort']].map(([k, l]) => html`<option value="${k}" ${p.ergebnis === k ? 'selected' : ''}>${l}</option>`)}</select></label></section>
      <div class="ed-ende"><a class="btn zurueck" id="abbruch" href="${liste}">Abbrechen</a><button class="primary">${neu ? 'Erstellen' : 'Speichern'}</button></div></div>
    <aside class="ed-vorschau"><h3>Vorschau</h3><div class="card" inert></div></aside></form>`);
  const f = $('#ue', el), ol = $('.ed-liste', f), typ = () => $('[name=typ]:checked', f).value;
  const lesen = () => {
    const t = typ(), wahl = t === 'auswahl' || t === 'rang', von = f.von.value.trim(), bis = f.bis.value.trim(), mehrfach = t === 'auswahl' && f.mehrfach.checked, max = Math.floor(f.max.value);
    return { frage: f.frage.value.trim(), typ: t, optionen: wahl ? texte.map((x) => x.trim()) : t === 'skala' && (von || bis) ? [von, bis] : [], mehrfach, max_auswahl: mehrfach && max > 0 ? max : null, eigene: t === 'auswahl' && f.eigene.checked,
      offen: f.offen.checked, offen_bis: f.offen_bis.value ? new Date(f.offen_bis.value).toISOString() : null, ergebnis: t === 'text' ? 'komitee' : f.ergebnis.value, anonym: f.anonym.checked, nur_link: !f.sichtbar.checked };
  };
  const vorschau = () => {
    const t = typ(), v = lesen();
    $$('[data-fuer]', f).forEach((x) => { x.hidden = !x.dataset.fuer.split(' ').includes(t); });
    $('[data-feld=max]', f).hidden = !f.mehrfach.checked;
    v.optionen = t === 'skala' ? v.optionen : v.optionen.filter(Boolean);
    const info = pollInfo(v);
    put($('.ed-vorschau .card', f), html`<h3>${v.frage || 'Frage'}</h3>${info ? html`<p class="muted">${info}</p>` : ''}${pollFelder({ ...v, offen: true, offen_bis: null })}<button type="button" class="primary">${t === 'text' ? 'Absenden' : 'Abstimmen'}</button>`);
  };
  const zeichnen = (fokus) => {
    put(ol, html`${texte.map((x, i) => html`<li><input value="${x}" maxlength="80" aria-label="Antwort ${i + 1}" placeholder="Antwort ${i + 1}" data-i="${i}" autocomplete="off">
      ${fest ? '' : html`<button type="button" class="ghost" data-hoch="${i}" aria-label="Nach oben" ${i ? '' : 'disabled'}>↑</button><button type="button" class="ghost" data-runter="${i}" aria-label="Nach unten" ${i < texte.length - 1 ? '' : 'disabled'}>↓</button>`}
      <button type="button" class="ghost" data-raus="${i}" aria-label="Antwort ${i + 1} entfernen" ${texte.length > 2 ? '' : 'disabled'}>×</button></li>`)}`);
    if (fokus != null) $(`[data-i="${fokus}"]`, ol)?.focus();
    vorschau();
  };
  zeichnen(); if (neu) f.frage.focus();
  f.addEventListener('input', (ev) => { dirty = true; if (ev.target.dataset.i) texte[ev.target.dataset.i] = ev.target.value; vorschau(); });
  ol.addEventListener('keydown', (ev) => {
    const i = Number(ev.target.dataset.i); if (Number.isNaN(i)) return;
    if (ev.key === 'Enter') { ev.preventDefault(); if (fest && i < alteZahl - 1) return; texte.splice(i + 1, 0, ''); zeichnen(i + 1); }
    if (ev.key === 'Backspace' && !ev.target.value && texte.length > 2 && i >= alteZahl) { ev.preventDefault(); texte.splice(i, 1); zeichnen(Math.max(0, i - 1)); }
  });
  ol.addEventListener('paste', (ev) => {
    const z = ev.clipboardData.getData('text').split(/\r?\n/).map((x) => x.trim()).filter(Boolean), i = Number(ev.target.dataset.i); if (z.length < 2 || i < alteZahl) return;
    ev.preventDefault(); dirty = true; texte.splice(i, texte[i] ? 0 : 1, ...z.map((x) => x.slice(0, 80))); texte = texte.filter((x, k) => x || k < alteZahl); while (texte.length < 2) texte.push(''); zeichnen();
  });
  ol.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return; const { hoch, runter, raus } = b.dataset;
    const tausch = (a, c) => { [texte[a], texte[c]] = [texte[c], texte[a]]; dirty = true; zeichnen(c); };
    if (hoch) tausch(Number(hoch), hoch - 1);
    else if (runter) tausch(Number(runter), Number(runter) + 1);
    else if (raus) {
      const i = Number(raus);
      if (i < alteZahl) {
        try { if (!(await confirmBox(`„${p.optionen[i]}“ mit allen Stimmen dafür sofort entfernen?`))) return; await DB.rpc('poll_remove_option', { p_poll: p.id, p_index: i }); } catch (err) { return toast(err.message, true); }
        p.optionen.splice(i, 1); alteZahl--;
      }
      texte.splice(i, 1); dirty = true; zeichnen();
    }
  });
  on(f, '#mehr', () => { texte.push(''); zeichnen(texte.length - 1); });
  on(el, '.zurueck', async (a, ev) => { if (!dirty) return; ev.preventDefault(); if (await confirmBox('Änderungen verwerfen?')) location.hash = liste; });
  on(el, '#ue', async (x, ev) => {
    const v = lesen(), btn = $('.ed-ende .primary', f);
    if (!v.frage) throw new Error('Bitte eine Frage eingeben');
    if (v.typ === 'auswahl' || v.typ === 'rang') {
      if (v.optionen.slice(0, alteZahl).some((t) => !t)) throw new Error('Antworten mit Stimmen bitte über das × entfernen');
      v.optionen = v.optionen.filter(Boolean);
      if (v.optionen.length < 2) throw new Error('Mindestens zwei Antworten');
      if (v.optionen.length > 40) throw new Error('Höchstens 40 Antworten');
      if (new Set(v.optionen.map((t) => t.toLowerCase())).size < v.optionen.length) throw new Error('Eine Antwort gibt es doppelt');
    }
    btn.disabled = true;
    try {
      if (neu) await DB.insert('polls', { event_id: wahl ? f.event.value : e.id, ...v });
      else {
        if (alteZahl) {
          const jetzt = (await DB.list('polls', { id }))[0]?.optionen || [], dazu = jetzt.slice(alteZahl);
          if (dazu.length) { const eigene = v.optionen.slice(alteZahl).filter((t) => !dazu.some((y) => y.toLowerCase() === t.toLowerCase())); v.optionen = [...v.optionen.slice(0, alteZahl), ...dazu, ...eigene]; }
        }
        await DB.update('polls', id, v);
      }
    } catch (err) { btn.disabled = false; throw err; }
    toast(neu ? 'Umfrage erstellt' : 'Gespeichert'); location.hash = liste;
  }, 'submit');
}

Tabs.umfragen = async (el, e, sub) => {
  const kom = isKom();
  if (sub && kom) return umfrageEditor(el, e, sub);
  const [polls, votes, erg, leute] = await Promise.all([DB.list('polls', { event_id: e.id }), DB.list('poll_votes'), DB.rpc('poll_results', { p_event: e.id }), kom ? DB.list('students') : []]);
  if (!kom) polls.splice(0, polls.length, ...polls.filter((p) => !p.nur_link));
  polls.sort((a, b) => pollOffen(b) - pollOffen(a) || b.created_at.localeCompare(a.created_at));
  const alle = leute.filter((s) => s.rolle !== 'admin').sort(nachName);
  put(el, html`${kom ? html`<a class="btn primary" id="new" href="#/event/${e.id}/umfragen/neu">+ Umfrage</a>` : ''}${polls.length ? '' : empty('Noch keine Umfragen.')}
    <div class="umfragen">${polls.map((p) => {
      const r = erg.find((x) => x.id === p.id), mine = votes.find((x) => x.poll_id === p.id && x.student_id === ME.id), info = [pollInfo(p), kom && p.nur_link ? (p.kurz || p.teilen ? 'nur über den Link' : 'nicht angezeigt') : ''].filter(Boolean).join(' · '), gaeste = r?.gaeste || 0, anzahl = p.nur_link ? `${r?.stimmen || 0} über den Link` : `${(r?.stimmen || 0) - gaeste} von ${alle.length} haben abgestimmt${gaeste ? `, ${gaeste} über den Link` : ''}`;
      return html`<form class="card" data-vote="${p.id}"><h3>${p.frage}</h3>${info ? html`<p class="muted">${info}</p>` : ''}
        ${pollFelder(p, mine, r, kom)}
        ${r?.texte?.length ? html`<details class="texte"><summary>${r.texte.length} ${r.texte.length === 1 ? 'Antwort' : 'Antworten'}</summary><ul>${r.texte.map((t) => html`<li class="pre">${t}</li>`)}</ul></details>` : ''}
        <div class="row">${pollOffen(p) ? html`<button class="primary">${mine ? 'Ändern' : p.typ === 'text' ? 'Absenden' : 'Abstimmen'}</button>` : ''}
          ${kom ? html`<button type="button" data-teilen="${p.id}">Teilen</button><a class="btn" href="#/event/${e.id}/umfragen/${p.id}">Bearbeiten</a><button type="button" data-csv="${p.id}">Als CSV</button><button type="button" class="ghost" data-del="${p.id}">Löschen</button>` : ''}</div>
        ${kom ? html`<p class="beteiligung">${p.anonym ? html`<span>${anzahl}</span>` : html`<button type="button" class="link" data-wer="${p.id}">${anzahl}</button>`}</p>` : r?.stimmen ? html`<p class="beteiligung">${r.stimmen} ${r.stimmen === 1 ? 'Stimme' : 'Stimmen'}</p>` : ''}</form>`;
    })}</div>`);
  const poll = (b) => polls.find((p) => p.id === (b.dataset.del || b.dataset.csv || b.dataset.wer || b.dataset.teilen || b.closest('[data-vote]').dataset.vote));
  on(el, '[data-teilen]', async (b) => {
    const p = poll(b);
    if (!p.kurz) { const kurz = kurzCode(); await DB.update('polls', p.id, { kurz }); p.kurz = kurz; }
    const url = pollLink(p);
    const d = fensterZeigen('Umfrage teilen', html`<p class="muted">Jeder mit dem Link kann ohne Konto abstimmen.</p>
      <div class="linkzeile"><input readonly value="${url}" aria-label="Link"><button type="button" class="primary" data-kopie>Kopieren</button></div>
      <div class="linkqr">${qrSvg(url)}</div>
      <label class="check"><input type="checkbox" data-nurlink ${p.nur_link ? '' : 'checked'}> Auch allen Schülern in der App anzeigen</label>
      <div class="row">${navigator.share ? html`<button type="button" data-senden>Senden</button>` : ''}<button type="button" class="ghost" data-linkaus>Link deaktivieren</button></div>`);
    d.addEventListener('close', () => refresh());
    $('[data-kopie]', d).onclick = async () => { const i = $('.linkzeile input', d); try { await navigator.clipboard.writeText(url); } catch { i.select(); document.execCommand('copy'); } toast('Link kopiert'); };
    if (navigator.share) $('[data-senden]', d).onclick = () => navigator.share({ title: p.frage, url }).catch(() => {});
    const sicher = (fn) => async (ev) => { try { await fn(ev); } catch (err) { toast(err.message, true); } };
    $('[data-nurlink]', d).onchange = sicher((ev) => DB.update('polls', p.id, { nur_link: !ev.target.checked }));
    $('[data-linkaus]', d).onclick = sicher(async () => { await DB.update('polls', p.id, { kurz: null, teilen: null }); d.close(); toast('Link deaktiviert'); });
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
      ${gaeste.length ? html`<h4>Über den Link</h4><dl>${gaeste.map((x) => html`<dt>${x.gast_name || 'Ohne Namen'}</dt><dd>${antwortText(p, x)}</dd>`)}</dl>` : ''}
      ${fehlt.length && !p.nur_link ? html`<h4>Fehlt noch</h4><p>${fehlt.map(voll).join(', ')}</p>` : ''}</div>`);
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
        <div class="row">${mine ? html`${SETTINGS.tausch_erlaubt === false && !own.tausch ? '' : html`<button data-offer="${s.id}" data-v="${own.tausch ? '' : '1'}">${own.tausch ? 'Tauschangebot zurückziehen' : 'Zum Tausch anbieten'}</button>`}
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
