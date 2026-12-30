'use strict';
Tabs.kasse = async (el, e) => {
  const [products, sales, names] = await Promise.all([DB.list('products', { event_id: e.id }), DB.list('sales', { event_id: e.id }), DB.rpc('student_names')]);
  sales.sort((a, b) => b.created_at.localeCompare(a.created_at));
  names.sort(nachName);
  let sel = products.find((p) => p.id === sessionStorage.getItem('prod')) || products[0];
  const who = (s) => `${s.vorname} ${s.nachname}`.trim() || '–';
  const hasTickets = (s) => products.find((p) => p.id === s.product_id)?.ist_ticket;
  put(el, html`${isKom() ? html`<div class="row"><button id="newP">+ Produkt</button>${sel ? html`<button class="ghost" id="delP">Ausgewähltes Produkt löschen</button>` : ''}</div>` : ''}
    ${sel ? html`<div class="products">${products.map((p) => html`<button data-p="${p.id}" class="${p === sel ? 'on' : ''}"><b>${p.name}</b>${euro(p.preis)}</button>`)}</div>
    <form class="card" id="sale"><datalist id="people">${names.map((n) => html`<option value="${voll(n)}">${n.klasse}</option>`)}</datalist>
      <h3>Käufer</h3><div class="cols"><input name="vorname" placeholder="Vorname" list="people" autocomplete="off"><input name="nachname" placeholder="Nachname"><input name="klasse" placeholder="Klasse"></div>
      <div id="rec"><h3>Geht an</h3><div class="cols"><input name="an_name" placeholder="Name" list="people" autocomplete="off"><input name="an_klasse" placeholder="Klasse"></div><input name="nachricht" placeholder="Grußbotschaft (optional)" maxlength="140"></div>
      <div class="row"><label>Menge <input class="num" name="menge" type="number" min="1" max="100" value="1"></label><label class="check"><input type="checkbox" name="bezahlt" checked> bezahlt</label><span class="total" id="total"></span><button class="primary">Verkaufen</button></div></form>`
      : empty('Noch keine Produkte.')}
    <div class="stats"><div><b>${sales.reduce((a, s) => a + s.menge, 0)}</b>Stück verkauft</div><div><b>${euro(sales.filter((s) => s.bezahlt).reduce((a, s) => a + Number(s.summe), 0))}</b>eingenommen</div><div><b>${euro(sales.filter((s) => !s.bezahlt).reduce((a, s) => a + Number(s.summe), 0))}</b>offen</div></div>
    <div class="row"><input type="search" id="q" placeholder="Suchen"><button id="tiles">PDF: Kacheln</button><button id="list">PDF: Liste</button></div>
    ${sales.length ? table(['Käufer', 'Klasse', 'Artikel', 'Geht an', 'Summe', 'Bezahlt', 'Erledigt', ''], sales.map((s) => [who(s), s.klasse, `${s.menge}× ${s.produkt}`, s.an_name ? `${s.an_name} ${s.an_klasse}` : '–', euro(s.summe),
      html`<input type="checkbox" data-paid="${s.id}" ${s.bezahlt ? 'checked' : ''} aria-label="bezahlt">`, html`<input type="checkbox" data-done="${s.id}" ${s.geliefert ? 'checked' : ''} aria-label="geliefert">`,
      html`${hasTickets(s) ? html`<button class="small" data-qr="${s.id}">QR</button>` : ''}${isKom() ? html`<button class="small ghost" data-del="${s.id}">Storno</button>` : ''}`])) : empty('Noch keine Verkäufe.')}`);

  const form = $('#sale', el);
  const sync = () => {
    if (!form) return;
    $('#rec', el).hidden = !sel.mit_empfaenger; form.an_name.required = sel.mit_empfaenger;
    $('#total', el).textContent = euro(sel.preis * (Number(form.menge.value) || 0));
    $$('[data-p]', el).forEach((b) => b.classList.toggle('on', b.dataset.p === sel.id));
  };
  sync();
  on(el, '[data-p]', (b) => { sel = products.find((p) => p.id === b.dataset.p); sessionStorage.setItem('prod', sel.id); sync(); });
  
  const pick = (i, fill) => { const n = names.find((x) => voll(x) === i.value); if (n) fill(n); };
  if (form) {
    form.menge.addEventListener('input', sync);
    form.vorname.addEventListener('change', () => pick(form.vorname, (n) => { form.vorname.value = n.vorname; form.nachname.value = n.nachname; form.klasse.value = n.klasse; }));
    form.an_name.addEventListener('change', () => pick(form.an_name, (n) => { form.an_klasse.value = n.klasse; }));
  }
  on(el, '#sale', async (f) => {
    const btn = $('button.primary', f); btn.disabled = true;
    try {
      const rec = sel.mit_empfaenger;
      await DB.rpc('create_sale', { p_product: sel.id, p_menge: Number(f.menge.value), p_vorname: f.vorname.value.trim(), p_nachname: f.nachname.value.trim(), p_klasse: f.klasse.value.trim(),
        p_an_name: rec ? f.an_name.value.trim() : '', p_an_klasse: rec ? f.an_klasse.value.trim() : '', p_nachricht: rec ? f.nachricht.value.trim() : '', p_bezahlt: f.bezahlt.checked });
      toast('Verkauft'); await refresh();
    } finally { btn.disabled = false; }
  }, 'submit');
  on(el, '#newP', async () => {
    const v = await dialog('Neues Produkt', [{ n: 'name', label: 'Name', required: true }, { n: 'preis', label: 'Preis in €', type: 'number', step: '0.01' },
      { n: 'mit_empfaenger', label: 'Geht an jemand anderen', type: 'checkbox' }, { n: 'ist_ticket', label: 'Eintrittsticket mit QR-Code', type: 'checkbox' }]);
    if (v) { const p = await DB.insert('products', { event_id: e.id, ...v }); sessionStorage.setItem('prod', p.id); refresh(); }
  });
  on(el, '#delP', async () => { if (await confirmBox(`„${sel.name}“ löschen? Bisherige Verkäufe bleiben.`)) { await DB.remove('products', sel.id); refresh(); } });
  on(el, '#q', (i) => { const q = i.value.toLowerCase(); $$('tbody tr', el).forEach((tr) => { tr.hidden = !tr.textContent.toLowerCase().includes(q); }); }, 'input');
  on(el, '[data-paid]', async (c) => { await DB.update('sales', c.dataset.paid, { bezahlt: c.checked }); refresh(); }, 'change');
  on(el, '[data-done]', (c) => DB.update('sales', c.dataset.done, { geliefert: c.checked }), 'change');
  on(el, '[data-del]', async (b) => { if (await confirmBox('Verkauf stornieren?')) { await DB.remove('sales', b.dataset.del); refresh(); } });
  on(el, '[data-qr]', async (b) => {
    if (!sales.find((s) => s.id === b.dataset.qr).bezahlt) throw new Error('Erst als bezahlt markieren, dann QR-Code drucken');
    printDoc(ticketCards(await DB.rpc('sale_tickets', { p_sale: b.dataset.qr }), e));
  });
  
  const sorted = () => { const key = (s) => `${s.an_klasse || s.klasse}|${s.an_name || who(s)}`; return [...sales].sort((a, b) => key(a).localeCompare(key(b), 'de')); };
  const need = (fn) => () => (sales.length ? fn() : toast('Noch keine Verkäufe'));
  on(el, '#tiles', need(() => printDoc(html`<div class="tiles">${sorted().map((s) => html`<div class="tile"><small>${s.menge}× ${s.produkt}</small><span class="big">${s.an_name || who(s)}</span><b>${s.an_klasse || s.klasse}</b>
    ${s.nachricht ? html`<span>„${s.nachricht}“</span>` : ''}${s.an_name ? html`<small>von ${who(s)} ${s.klasse}</small>` : ''}</div>`)}</div>`)));
  on(el, '#list', need(() => printDoc(html`<h2>${e.titel}: Verkaufsliste</h2>${table(['An', 'Klasse', 'Artikel', 'Von', 'Klasse', 'Nachricht', 'Bezahlt', '✓'], sorted().map((s) => [s.an_name, s.an_klasse, `${s.menge}× ${s.produkt}`, who(s), s.klasse, s.nachricht, s.bezahlt ? 'ja' : 'NEIN', '☐']))}`)));
};

const SCAN = { ok: 'Gültig – herein!', benutzt: 'Schon eingecheckt', unbekannt: 'Ticket unbekannt', falsches_event: 'Anderes Event', unbezahlt: 'Noch nicht bezahlt' };
Tabs.einlass = async (el, e, sub) => {
  put(el, html`<div class="card narrow"><div class="scanner" id="scanbox" hidden><video id="cam" playsinline muted></video><div class="sc-frame"><i></i><i></i><i></i><i></i></div></div><div class="row"><button class="primary" id="start">Kamera starten</button></div>
    <form id="manual" class="row"><input name="code" placeholder="Code eingeben" autocomplete="off"><button>Prüfen</button></form></div>
    <dialog id="scan"><div id="result" aria-live="assertive"></div><button class="wide" id="next" autofocus>Weiter scannen</button></dialog>`);
  let stream = null, raf = 0, last = '', lastAt = 0, busy = false, alive = true;
  cleanup = () => { alive = false; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  // Ergebnis als Fenster 
  const fenster = $('#scan', el);
  const zeige = (inhalt) => { if (!alive) return; put($('#result', el), inhalt); if (!fenster.open) fenster.showModal(); };
  const meldung = (cls, titel, wer, extra = '') => zeige(html`<div class="result ${cls}"><div class="icon">${cls === 'ok' ? '✓' : '✕'}</div><b>${titel}</b><span>${wer}</span>${extra}</div>`);
  on(el, '#next', () => fenster.close());
  fenster.addEventListener('close', () => { lastAt = Date.now(); });
  const einchecken = async (token) => DB.rpc('check_in', { p_token: token, p_event: e.id });
  const auschecken = async (token) => { await DB.rpc('check_out', { p_token: token, p_event: e.id }); toast('Ausgecheckt'); };
  // Gruppen-Code -> alle Tickets zeigen, einzeln oder gemeinsam abhaken
  const showGroup = async (id) => {
    const list = await DB.rpc('group_tickets', { p_group: id });
    if (!alive) return;
    if (!list.length) return meldung('warn', 'Gruppe unbekannt', '');
    const wer = `${list[0].inhaber} ${list[0].klasse}`;
    if (list[0].event_id !== e.id) return meldung('warn', 'Anderes Event', wer);
    const frei = list.filter((t) => !t.eingecheckt_am && t.bezahlt);
    zeige(html`<div class="group"><span class="date">Gruppenticket</span><h3>${wer}</h3><p class="muted">${list.filter((t) => t.eingecheckt_am).length} von ${list.length} schon drin</p>
      ${frei.length ? html`<button class="primary wide" id="all">Alle ${frei.length} abhaken</button>` : ''}
      ${list.map((t, i) => html`<div class="shiftrow"><div><b>Ticket ${i + 1}</b><span class="muted">${t.token.slice(0, 8).toUpperCase()}</span></div>
        ${t.eingecheckt_am ? html`<span class="pill ok">✓ drin seit ${new Date(t.eingecheckt_am).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>${isKom() ? html`<button class="small" data-out="${t.token}">Auschecken</button>` : ''}`
          : t.bezahlt ? html`<button class="small" data-in="${t.token}">Abhaken</button>` : html`<span class="pill warn">nicht bezahlt</span>`}</div>`)}</div>`);
    const abhaken = async (tokens, btn) => {
      btn.disabled = true;
      let n = 0;
      for (const t of tokens) if ((await einchecken(t)).status === 'ok') n++;
      toast(n === tokens.length ? `${n} eingecheckt` : `${n} von ${tokens.length} eingecheckt, Rest war schon vergeben`, n !== tokens.length);
      navigator.vibrate?.(80);
      await showGroup(id);
    };
    on($('#result', el), '#all', (b) => abhaken(frei.map((t) => t.token), b));
    on($('#result', el), '[data-in]', (b) => abhaken([b.dataset.in], b));
    on($('#result', el), '[data-out]', async (b) => { b.disabled = true; await auschecken(b.dataset.out); await showGroup(id); });
  };
  const check = async (text) => {
    let raw = text.trim().toLowerCase(), group = raw.startsWith('abig:');
    let token = raw.replace(/^abig?:/, '');
    // 8-stelliger code 
    if (/^[0-9a-f]{8}$/.test(token) && isKom()) {
      const all = await DB.list('tickets', { event_id: e.id });
      const t = all.filter((x) => x.token.startsWith(token)), g = all.find((x) => gruppeVon(x)?.startsWith(token));
      if (t.length === 1) token = t[0].token; else if (g) { token = gruppeVon(g); group = true; }
    }
    if (group) {
      if (!/^[0-9a-f-]{36}$/.test(token)) return meldung('warn', 'Gruppe unbekannt', '');
      navigator.vibrate?.(60);
      return showGroup(token);
    }
    const r = await einchecken(token);
    meldung(r.status === 'ok' ? 'ok' : 'warn', SCAN[r.status], `${r.inhaber || ''} ${r.klasse || ''}`, html`${r.am ? html`<small>um ${new Date(r.am).toLocaleTimeString('de-DE')}</small>${isKom() ? html`<button class="wide" id="out">Auschecken</button>` : ''}` : ''}${r.anzahl > 1 ? html`<button class="wide" id="grp">Ganze Gruppe anzeigen (${r.anzahl})</button>` : ''}`);
    on($('#result', el), '#out', async (b) => { b.disabled = true; await auschecken(token); meldung('ok', 'Ausgecheckt', `${r.inhaber || ''} ${r.klasse || ''}`); });
    on($('#result', el), '#grp', () => showGroup(r.gruppe));
    navigator.vibrate?.(r.status === 'ok' ? 80 : [80, 80, 200]);
  };
  on(el, '#manual', async (f) => { if (f.code.value.trim()) await check(f.code.value); f.reset(); }, 'submit');
  on(el, '#start', async (b) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera braucht eine https-Adresse');
    if (!window.jsQR) throw new Error('Scanner konnte nicht geladen werden (Internet?)');
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (!alive) return s.getTracks().forEach((t) => t.stop());
    stream = s; b.hidden = true;
    const v = $('#cam', el); v.srcObject = s; $('#scanbox', el).hidden = false; await v.play();
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (!alive) return;
      if (v.videoWidth && !busy && !fenster.open) {
        c.width = v.videoWidth; c.height = v.videoHeight; g.drawImage(v, 0, 0);
        const hit = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (hit && hit.data && (hit.data !== last || Date.now() - lastAt > 2000)) {
          last = hit.data; busy = true;
          const box = $('#scanbox', el); box.classList.remove('hit'); void box.offsetWidth; box.classList.add('hit');
          check(hit.data).catch((err) => { toast(err.message, true); last = ''; }).finally(() => { busy = false; lastAt = Date.now(); });
        } else if (hit && hit.data === last) lastAt = Date.now();
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
  });
  if (sub === 'scan') $('#start', el).click();
};

Tabs.aufgaben = async (el, e) => {
  const [tasks, names] = await Promise.all([DB.list('tasks', { event_id: e.id }), DB.list('students')]);
  const team = names.filter((n) => n.rolle !== 'schueler'), others = names.filter((n) => n.rolle === 'schueler').sort(nachName);
  tasks.sort((a, b) => a.erledigt - b.erledigt || String(a.faellig || '9').localeCompare(String(b.faellig || '9')));
  put(el, html`<button class="primary" id="new">+ Aufgabe</button>${tasks.length ? '' : empty('Noch keine Aufgaben.')}
    ${tasks.map((t) => html`<div class="line"><label class="check"><input type="checkbox" data-done="${t.id}" ${t.erledigt ? 'checked' : ''}> ${t.titel}</label>
      <span class="muted">${voll(names.find((n) => n.id === t.student_id))}${t.faellig ? ' · bis ' + datum(t.faellig) : ''}</span><button class="small ghost" data-del="${t.id}">Löschen</button></div>`)}`);
  on(el, '#new', async () => {
    const v = await dialog('Neue Aufgabe', [{ n: 'titel', label: 'Aufgabe', required: true }, { n: 'student_id', label: 'Zuständig', type: 'select', options: [['', '– niemand –'], ...[...team, ...others].map((n) => [n.id, voll(n)])] }, { n: 'faellig', label: 'Fällig bis', type: 'date' }]);
    if (v) { await DB.insert('tasks', { event_id: e.id, titel: v.titel, student_id: v.student_id || null, faellig: v.faellig || null }); refresh(); }
  });
  on(el, '[data-done]', async (c) => { await DB.rpc('finish_task', { p_task: c.dataset.done, p_done: c.checked }); refresh(); }, 'change');
  on(el, '[data-del]', async (b) => { await DB.remove('tasks', b.dataset.del); refresh(); });
};

Tabs.finanzen = async (el, e) => {
  const f = { event_id: e.id };
  const [orders, sales, costs] = await Promise.all([DB.list('ticket_orders', f), DB.list('sales', f), DB.list('expenses', f)]);
  const t = orders.reduce((a, o) => a + o.freigeschaltet * e.ticket_preis, 0), s = sales.filter((x) => x.bezahlt).reduce((a, x) => a + Number(x.summe), 0), c = costs.reduce((a, x) => a + Number(x.betrag), 0);
  put(el, html`<div class="stats"><div><b>${euro(t)}</b>Vorverkauf</div><div><b>${euro(s)}</b>Kasse</div><div><b>${euro(c)}</b>Ausgaben</div><div class="${t + s - c < 0 ? 'neg' : 'pos'}"><b>${euro(t + s - c)}</b>Ergebnis</div></div>
    <button class="primary" id="new">+ Ausgabe</button>
    ${costs.length ? table(['Ausgabe', 'Betrag', ''], costs.map((x) => [x.titel, euro(x.betrag), html`<button class="small ghost" data-del="${x.id}">Löschen</button>`])) : empty('Noch keine Ausgaben.')}
    <p class="muted">Vorverkauf zum aktuellen Ticketpreis</p>`);
  on(el, '#new', async () => { const v = await dialog('Neue Ausgabe', [{ n: 'titel', label: 'Wofür?', required: true }, { n: 'betrag', label: 'Betrag in €', type: 'number', step: '0.01' }]); if (v) { await DB.insert('expenses', { ...f, ...v }); refresh(); } });
  on(el, '[data-del]', async (b) => { await DB.remove('expenses', b.dataset.del); refresh(); });
};

Tabs.sitzplan = async (el, e) => {
  const [rows, students, orders, sales] = await Promise.all([DB.list('seatplans', { event_id: e.id }), DB.list('students'), DB.list('ticket_orders', { event_id: e.id }), DB.list('sales', { event_id: e.id })]);
  let row = rows[0], timer = 0, pending = null;
  put(el, html`<div class="toosmall" hidden><b>Display zu klein</b><p>Benutze für den Sitzplan ein größeres Gerät wie iPad oder Laptop.</p></div><iframe id="seat" title="Sitzplan" allow="fullscreen" allowfullscreen hidden></iframe>`);
  const frame = $('#seat', el);
  // Hinweis Handy
  const passt = () => {
    const klein = Math.min(screen.width, screen.height) < 700 || innerWidth < 700;
    $('.toosmall', el).hidden = !klein; frame.hidden = klein;
    if (!klein && !frame.src) frame.src = 'sitzplan/index.html?embed=1';
  };
  const flush = async () => {
    clearTimeout(timer); if (!pending) return; const data = pending; pending = null;
    try {
      if (row) await DB.update('seatplans', row.id, { data }); else row = await DB.insert('seatplans', { event_id: e.id, data });
    } catch (err) { toast('Sitzplan nicht gespeichert: ' + err.message, true); }
  };
  const onMsg = (m) => {
    if (m.source !== frame.contentWindow) return;
    if (m.data?.type === 'abi-ready') {
      frame.contentWindow.postMessage({ type: 'abi-init', state: row?.data || null, project: { name: e.titel, date: e.start_date, code: '' },
        students: students.sort(nachName).map((s) => ({ id: s.id, name: voll(s), klasse: s.klasse, tickets: orders.find((o) => o.student_id === s.id)?.genehmigt || 0 }))
          .concat(sales.filter(istGast).map((s) => ({ id: s.id, name: s.vorname, klasse: s.klasse, tickets: s.menge, gast: true }))) }, '*');
    } else if (m.data?.type === 'abi-full') frame.classList.toggle('full', m.data.an);
    else if (m.data?.type === 'abi-save') { pending = m.data.state; clearTimeout(timer); timer = setTimeout(flush, 700); }
  };
  window.addEventListener('message', onMsg); window.addEventListener('resize', passt); passt();
  cleanup = () => { window.removeEventListener('message', onMsg); window.removeEventListener('resize', passt); flush(); };
};
